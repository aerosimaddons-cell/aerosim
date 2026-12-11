/* AeroSim Appwrite bridge: keeps the original UI while replacing Supabase with Appwrite. */
(function () {
  "use strict";
  const { Client, Account, TablesDB, Storage, Functions, Teams, Query, ID, Permission, Role } = Appwrite;
  const ENDPOINT = "https://nyc.cloud.appwrite.io/v1";
  const PROJECT = "6b1ac868003de61e6b8a";
  const DATABASE = "aerosim";
  const ASSETS = "aerosim-assets";
  const API_FUNCTION = "aerosim-api";

  const client = new Client().setEndpoint(ENDPOINT).setProject(PROJECT);
  const account = new Account(client);
  const tables = new TablesDB(client);
  const storage = new Storage(client);
  const functions = new Functions(client);
  const teams = new Teams(client);
  let cachedUser = null;
  let authListeners = [];

  const normalizeUser = user => user ? ({ ...user, id: user.$id, user_metadata: user.user_metadata || {} }) : null;
  async function getUser() {
    try { cachedUser = normalizeUser(await account.get()); return cachedUser; }
    catch (_) { cachedUser = null; return null; }
  }
  async function isOwner() {
    try {
      const user = await getUser();
      if (!user) return false;
      const result = await teams.listMemberships({ teamId: "aerosim-owners", queries: [Query.limit(100)] });
      return (result.memberships || []).some(m => m.userId === user.id && (m.roles || []).some(r => r === "owner" || r === "admin"));
    } catch (_) { return false; }
  }
  function emit(event, user) {
    cachedUser = normalizeUser(user);
    const session = cachedUser ? { user: cachedUser } : null;
    authListeners.forEach(fn => { try { fn(event, session); } catch (e) { console.error(e); } });
  }
  async function invoke(action, params = {}) {
    const execution = await functions.createExecution({
      functionId: API_FUNCTION,
      body: JSON.stringify({ action, ...params }),
      async: false,
      method: "POST"
    });
    const status = Number(execution.responseStatusCode || 200);
    let payload = {};
    try { payload = execution.responseBody ? JSON.parse(execution.responseBody) : {}; } catch (_) {}
    if (execution.status !== "completed" || status >= 400 || payload.error) {
      throw new Error(payload.error || execution.errors || ("AeroSim API failed (" + status + ")."));
    }
    return payload;
  }
  const rowShape = row => row ? ({ ...row, id: row.$id || row.id }) : row;
  const queryFor = filters => filters.filter(f => f.key !== "id").map(f => Query.equal(f.key, [f.value]));

  const auth = {
    async getSession() {
      const user = await getUser();
      return { data: { session: user ? { user } : null }, error: null };
    },
    async signInWithPassword({ email, password }) {
      try {
        await account.createEmailPasswordSession({ email, password });
        const user = await getUser();
        emit("SIGNED_IN", user);
        return { data: { user, session: { user } }, error: null };
      } catch (error) { return { data: null, error }; }
    },
    async signUp({ email, password, options = {} }) {
      try {
        const meta = options.data || {};
        await account.create({ userId: ID.unique(), email, password, name: meta.display_name || meta.username || "AeroSim member" });
        await account.createEmailPasswordSession({ email, password });
        const user = await getUser();
        await invoke("profile_create", { username: meta.username, display_name: meta.display_name });
        let verificationSent = false;
        try {
          await account.createVerification({ url: location.origin + location.pathname + '?verify=1' });
          verificationSent = true;
        } catch (e) { console.warn("Email verification could not be sent:", e.message); }
        emit("SIGNED_IN", user);
        return { data: { user, session: { user }, verificationSent }, error: null };
      } catch (error) { return { data: null, error }; }
    },
    async signOut() {
      try { await account.deleteSession({ sessionId: "current" }); } catch (_) {}
      emit("SIGNED_OUT", null);
      return { error: null };
    },
    async updateUser({ password }) {
      try { await account.updatePassword({ password }); return { data: await getUser(), error: null }; }
      catch (error) { return { data: null, error }; }
    },
    onAuthStateChange(callback) {
      authListeners.push(callback);
      getUser().then(user => callback(user ? "SIGNED_IN" : "SIGNED_OUT", user ? { user } : null));
      return { data: { subscription: { unsubscribe: () => { authListeners = authListeners.filter(fn => fn !== callback); } } } };
    }
  };

  function from(tableId) {
    let operation = "select", fields = "*", filters = [], orders = [], payload = null, singleMode = "";
    const builder = {
      select(value = "*") { fields = value; return this; },
      eq(key, value) { filters.push({ key, value }); return this; },
      order(key, opts = {}) { orders.push(opts.ascending === false ? Query.orderDesc(key) : Query.orderAsc(key)); return this; },
      upsert(value) { operation = "upsert"; payload = value; return this; },
      insert(value) { operation = "insert"; payload = value; return this; },
      update(value) { operation = "update"; payload = value; return this; },
      delete() { operation = "delete"; return this; },
      single() { singleMode = "single"; return this.execute(); },
      maybeSingle() { singleMode = "maybe"; return this.execute(); },
      then(resolve, reject) { return this.execute().then(resolve, reject); },
      async execute() {
        try {
          let data = null;
          if (operation === "select") {
            const idFilter = filters.find(f => f.key === "id");
            if (idFilter) {
              try { data = rowShape(await tables.getRow({ databaseId: DATABASE, tableId, rowId: String(idFilter.value) })); }
              catch (e) { if (e.code === 404 || e.type === "document_not_found") data = null; else throw e; }
            } else {
              const result = await tables.listRows({ databaseId: DATABASE, tableId, queries: [...queryFor(filters), ...orders, Query.limit(100)] });
              data = (result.rows || []).map(rowShape);
            }
            if (singleMode) {
              if (Array.isArray(data)) data = data[0] || null;
              if (!data && singleMode === "single") throw new Error("No matching record was found.");
            }
          } else if (operation === "upsert" && tableId === "mods") {
            const result = await invoke("mod_submit", payload);
            data = rowShape(result.mod);
          } else if (operation === "upsert" && tableId === "mod_ratings") {
            const result = await invoke("rating_save", { mod_id: payload.mod_id, rating: payload.rating });
            data = rowShape(result.rating);
          } else if (operation === "insert" && tableId === "mod_comments") {
            const result = await invoke("comment_add", { mod_id: payload.mod_id, body: payload.body });
            data = rowShape(result.comment);
          } else if (operation === "update" && tableId === "profiles") {
            const result = await invoke("profile_update", payload);
            data = rowShape(result.profile);
          } else if (operation === "delete" && tableId === "mods") {
            const id = filters.find(f => f.key === "id")?.value;
            await invoke("mod_delete", { id });
            data = [];
          } else if (operation === "delete" && tableId === "mod_comments") {
            const id = filters.find(f => f.key === "id")?.value;
            await invoke("comment_delete", { id });
            data = [];
          } else {
            throw new Error("Unsupported AeroSim data operation: " + operation + " on " + tableId);
          }
          return { data, error: null };
        } catch (error) { return { data: null, error }; }
      }
    };
    return builder;
  }

  const storageShim = {
    from() {
      return {
        getPublicUrl(fileId) {
          const publicUrl = /^https?:/i.test(String(fileId || "")) ? String(fileId) :
            ENDPOINT + "/storage/buckets/" + ASSETS + "/files/" + encodeURIComponent(fileId) + "/view?project=" + PROJECT;
          return { data: { publicUrl } };
        },
        async remove(fileIds) {
          const errors = [];
          for (const id of fileIds || []) {
            if (/^https?:/i.test(String(id))) continue;
            try { await storage.deleteFile({ bucketId: ASSETS, fileId: id }); }
            catch (error) { errors.push(error); }
          }
          return { data: [], error: errors[0] || null };
        }
      };
    }
  };

  const rpc = async (name, args = {}) => {
    try {
      let result;
      if (name === "increment_mod_download") result = await invoke("download_increment", { mod_id: args.p_mod_id });
      else if (name === "owner_check") result = (await invoke("owner_check")).owner === true;
      else if (name === "owner_list_users") result = (await invoke("owner_list_users")).users;
      else if (name === "owner_list_mods") result = (await invoke("owner_list_mods")).mods.map(rowShape);
      else if (name === "owner_list_scan_queue") result = (await invoke("owner_list_scan_queue")).review.map(rowShape);
      else if (name === "owner_review_mod") result = await invoke("owner_review_mod", { mod_id: args.p_mod_id, action: args.p_action });
      else if (name === "owner_delete_user") result = (await invoke("owner_delete_user", { user_id: args.p_user_id })).ok === true;
      else if (name === "owner_delete_mod_storage_api") result = { deleted: (await invoke("owner_delete_mod", { mod_id: args.p_mod_id })).ok === true, paths: [] };
      else throw new Error("Unknown AeroSim action: " + name);
      return { data: result, error: null };
    } catch (error) { return { data: null, error }; }
  };

  window.aeroAppwrite = { client, account, tables, storage, functions, invoke, getUser, isOwner };
  window.supabase = { createClient: () => ({ auth, from, rpc, storage: storageShim }) };
})();