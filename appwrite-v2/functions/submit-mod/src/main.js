import { Client, Account, TablesDB, Storage, ID, Permission, Role } from "node-appwrite";

export default async ({ req, res, log, error }) => {
  try {
    if (req.method !== "POST") return res.json({ error: "Method not allowed" }, 405);
    const jwt = req.headers["x-appwrite-user-jwt"];
    if (!jwt) return res.json({ error: "Sign in required" }, 401);

    const endpoint = process.env.APPWRITE_FUNCTION_API_ENDPOINT;
    const projectId = process.env.APPWRITE_FUNCTION_PROJECT_ID;
    const apiKey = process.env.APPWRITE_FUNCTION_API_KEY;
    if (!endpoint || !projectId || !apiKey) return res.json({ error: "Function configuration incomplete" }, 500);

    const sessionClient = new Client().setEndpoint(endpoint).setProject(projectId).setJWT(jwt);
    const user = await new Account(sessionClient).get();
    const input = req.bodyJson || {};
    const admin = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
    const tables = new TablesDB(admin);
    const storage = new Storage(admin);

    if (input.action === "download") {
      const row = await tables.getRow({ databaseId: "aerosim", tableId: "v2_mods", rowId: String(input.mod_id || "") });
      if (!row.published) return res.json({ error: "This mod is not publicly available." }, 404);
      const fileId = String(input.file_id || "");
      if (fileId !== row.pc_file_path && fileId !== row.android_file_path) return res.json({ error: "File does not belong to this mod." }, 403);
      const count = Number(row.downloads || 0) + 1;
      await tables.updateRow({ databaseId: "aerosim", tableId: "v2_mods", rowId: row.$id, data: { downloads: count } });
      return res.json({ success: true, downloads: count });
    }

    const title = String(input.title || "").trim();
    const description = String(input.description || "").trim();
    const category = String(input.category || "");
    if (title.length < 3 || title.length > 255) return res.json({ error: "Mod title must be 3–255 characters." }, 400);
    if (description.length < 30 || description.length > 20000) return res.json({ error: "Description must be 30–20,000 characters." }, 400);
    if (!["Airports", "Aircraft", "Liveries", "Scenery", "Tools", "Other"].includes(category)) return res.json({ error: "Invalid category." }, 400);
    if (!input.pc_file_path && !input.android_file_path) return res.json({ error: "At least one package file is required." }, 400);
    if (!Array.isArray(input.screenshots) || input.screenshots.length < 1 || input.screenshots.length > 8) return res.json({ error: "Add 1–8 screenshots." }, 400);

    const fileIds = [...new Set([...input.screenshots, input.pc_file_path, input.android_file_path].filter(Boolean))];
    const privatePermissions = [
      Permission.read(Role.user(user.$id)),
      Permission.read(Role.team("aerosim-owners", "owner")),
      Permission.update(Role.team("aerosim-owners", "owner")),
      Permission.delete(Role.team("aerosim-owners", "owner"))
    ];
    for (const fileId of fileIds) {
      const file = await storage.getFile({ bucketId: "aerosim-mods", fileId });
      if (!(file.$permissions || []).some(p => p === 'read("user:' + user.$id + '")' || p === 'update("user:' + user.$id + '")')) {
        return res.json({ error: "An uploaded file does not belong to your account." }, 403);
      }
      await storage.updateFile({ bucketId: "aerosim-mods", fileId, permissions: privatePermissions });
    }

    const price = Math.max(0, Math.min(500, Number(input.price || 0)));
    if (!Number.isFinite(price)) return res.json({ error: "Invalid price." }, 400);
    if (price > 0 && !String(input.patreon_url || "").startsWith("https://")) return res.json({ error: "Paid mods require an HTTPS creator page." }, 400);

    const row = await tables.createRow({
      databaseId: "aerosim",
      tableId: "v2_mods",
      rowId: ID.unique(),
      data: {
        author_id: user.$id,
        author_username: String(input.author_username || user.name || "Pilot").slice(0, 128),
        title,
        category,
        tag: String(input.tag || "").slice(0, 100),
        description,
        version: String(input.version || "1.0").slice(0, 50),
        platforms: Array.isArray(input.platforms) ? input.platforms.filter(x => ["PC", "Android"].includes(x)) : [],
        screenshots: input.screenshots,
        pc_file_path: input.pc_file_path || "",
        pc_file_name: String(input.pc_file_name || "").slice(0, 255),
        android_file_path: input.android_file_path || "",
        android_file_name: String(input.android_file_name || "").slice(0, 255),
        price,
        patreon_url: price > 0 ? String(input.patreon_url) : "",
        status: "pending_review",
        published: false,
        downloads: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      },
      permissions: [
        Permission.read(Role.user(user.$id)),
        Permission.delete(Role.user(user.$id)),
        Permission.read(Role.team("aerosim-owners", "owner")),
        Permission.update(Role.team("aerosim-owners", "owner")),
        Permission.delete(Role.team("aerosim-owners", "owner"))
      ]
    });
    return res.json({ success: true, id: row.$id, status: "pending_review" });
  } catch (e) {
    error(String(e?.stack || e));
    return res.json({ error: e?.message || "Request failed." }, 500);
  }
};