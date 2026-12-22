import { emptyClient, normalizeClientData, pendencias, progress, phaseOf, classifyDoc, parseKnowledgeQuery, knowledgeProductMatches, extractKnowledgeField } from "./logic.js";

export const REQUIREMENT_BY_DOC = {
  identificacao: "identificacao_cpf",
  residencia: "comprovante_residencia",
  estadoCivilDoc: "certidao_estado_civil",
  rendaDoc: "comprovantes_renda",
  fgtsDoc: "ctps_fgts",
  imovelDoc: "imovel_matricula_vendedor",
  origemDoc: "origem_confirmada",
};
export const ALL_PERMISSIONS = [
  "clients.view","clients.create","clients.edit","clients.delete",
  "documents.upload","documents.download","documents.delete",
  "copy.ficha","copy.whatsapp","operators.manage",
  "knowledge.view","knowledge.edit","general_chat.use",
];
const digits = v => String(v || "").replace(/\D/g, "");
const numOrNull = v => { const n = Number(digits(v)); return n ? n : null; };
const boolOrNull = v => /sim/i.test(v || "") ? true : /não|nao/i.test(v || "") ? false : null;
const dateOrNull = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : null;
export const pendencyCode = (title, data) => {
  const doc = (data?.docs || []).find(d => d.title === title);
  if (doc && REQUIREMENT_BY_DOC[doc.id]) return REQUIREMENT_BY_DOC[doc.id];
  return "info_" + String(title).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60);
};
export function clientRow(data, operatorId = null) {
  const d = normalizeClientData(data);
  return {
    name: d.nome || "", cpf: d.cpf || null, birth_date: dateOrNull(d.nascimento),
    phone: d.telefone || null, email: d.email || null, origin: d.origem || null,
    broker: d.corretor || null, quinto_andar: boolOrNull(d.quintoAndar),
    marital_status: d.estadoCivil || null, income_composition: d.composicaoRenda || null,
    income: numOrNull(d.renda), income_type: d.tipoRenda || null,
    property_city: d.cidade || null, property_value: numOrNull(d.valorImovel),
    down_payment: numOrNull(d.entrada), fgts_balance: numOrNull(d.fgts),
    term_months: numOrNull(d.prazo), bank: d.banco || null, phase: phaseOf(d),
    progress: progress(d), triage_data: d, updated_by: operatorId,
  };
}
const clientView = row => {
  const data = normalizeClientData(row.triage_data || { nome: row.name || "" });
  const pend = pendencias(data);
  return { id: row.id, legacyId: row.legacy_id ?? null, data, progress: progress(data),
    pendencias: pend.length, pendenciasList: pend };
};
const safeName = name => String(name || "documento").normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 120) || "documento";
export function decodeBase64(value) {
  const clean = String(value || "").replace(/^data:[^;]+;base64,/, "");
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

export class SupabaseStore {
  constructor(env, operatorName = "Cadinho") {
    this.mode = "supabase";
    this.base = String(env.SUPABASE_URL || "").replace(/\/$/, "");
    this.key = env.SUPABASE_PUBLISHABLE_KEY || "";
    // Test mode has no user login. This application secret exists only as a
    // Worker secret binding and is sent server-to-server to Supabase; RLS
    // checks its hash, so the publishable key alone cannot read the data.
    this.appSecret = env.ALLAN_APP_SECRET || "";
    this.requestedOperator = String(operatorName || "Cadinho").slice(0, 80);
    // Workers' native fetch throws "Illegal invocation" when detached from
    // globalThis and later called as this.fetch(...). Bind explicitly.
    this.fetch = (env.SUPABASE_FETCH || fetch).bind(globalThis);
    this.operator = null;
    this.user = null;
  }
  async request(path, { method = "GET", body, headers = {}, raw = false } = {}) {
    const r = await this.fetch(this.base + path, {
      method,
      headers: { apikey: this.key, Authorization: `Bearer ${this.key}`,
        "x-allan-app-secret": this.appSecret,
        ...(body !== undefined && !(body instanceof Uint8Array) ? { "content-type": "application/json" } : {}),
        ...headers },
      body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body),
    });
    if (raw) {
      if (!r.ok) throw new HttpError(r.status, `Supabase recusou a operação (${r.status}).`);
      return r;
    }
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!r.ok) {
      const msg = data?.message || data?.msg || data?.error_description || data?.error || `Supabase HTTP ${r.status}`;
      throw new HttpError(r.status === 401 ? 401 : r.status === 403 ? 403 : 502, String(msg));
    }
    return data;
  }
  rest(table, query = "") { return `/rest/v1/${table}${query ? "?" + query : ""}`; }
  async initialize() {
    if (!this.appSecret) throw new HttpError(503,
      "Modo teste aguardando o segredo de aplicação do Worker.",
      { setup: "Configure o secret binding ALLAN_APP_SECRET no Worker allank e faça redeploy. Não coloque esse valor no navegador nem no repositório." });
    const rows = await this.request(this.rest("operators",
      "active=eq.true&select=*&order=created_at.asc"));
    const wanted = this.requestedOperator.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const aliases = wanted.includes("allan") ? ["allan"] :
      wanted.includes("cadinho") || wanted.includes("ricardo") ? ["cadinho", "ricardo"] : [wanted];
    const found = (rows || []).find(o => {
      const hay = `${o.name || ""} ${o.email || ""}`.normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "").toLowerCase();
      return aliases.some(a => a && hay.includes(a));
    }) || (rows || []).find(o => o.role === "admin") || rows?.[0];
    if (!found) throw new HttpError(503, "Nenhum operador ativo encontrado para o modo teste.");
    // Cadinho explicitly chose an open test: the selected operator is shown
    // and audited as administrator with every function available. This is not
    // authentication and must not be treated as secure permission control.
    this.operator = { ...found, role: "admin", active: true,
      permissions: [...ALL_PERMISSIONS], testMode: true, authenticated: false };
    this.user = null;
    return this.operator;
  }
  can() { return true; }
  require() {}
  async health() {
    // Public health never exposes client data; configuration presence only.
    return { ok: true, db: true, mode: this.mode, supabase: true, auth: "none-test", configured: !!this.appSecret };
  }
  async allClients() {
    this.require("clients.view");
    const rows = await this.request(this.rest("clients",
      "select=id,legacy_id,name,triage_data,progress,updated_at&deleted_at=is.null&order=updated_at.desc"));
    return rows.map(clientView);
  }
  async syncPendencies(clientId, data) {
    const wanted = pendencias(data).map(title => ({ code: pendencyCode(title, data), title }));
    const existing = await this.request(this.rest("pendencies",
      `client_id=eq.${clientId}&status=eq.aberta&select=id,code,title`));
    const wantedCodes = new Set(wanted.map(x => x.code));
    const resolvedIds = existing.filter(row => !wantedCodes.has(row.code)).map(row => row.id);
    if (resolvedIds.length) {
      // Uma única subrequest para baixar todas as pendências resolvidas.
      await this.request(this.rest("pendencies", `id=in.(${resolvedIds.join(",")})`), {
        method: "PATCH", headers: { Prefer: "return=minimal" },
        body: { status: "resolvida", resolved_by: this.operator.id, resolved_at: new Date().toISOString() },
      });
    }
    const existingCodes = new Set(existing.map(x => x.code));
    const inserts = wanted.filter(x => !existingCodes.has(x.code))
      .map(x => ({ client_id: clientId, code: x.code, title: x.title, status: "aberta", opened_by: this.operator.id }));
    if (inserts.length) await this.request(this.rest("pendencies"), {
      method: "POST", headers: { Prefer: "return=minimal" }, body: inserts,
    });
    return wanted;
  }
  async history(action, clientId = null, details = {}, entityType = "", entityId = null) {
    try {
      await this.request(this.rest("history"), { method: "POST", headers: { Prefer: "return=minimal" },
        body: { client_id: clientId, operator_id: this.operator?.id || null, action,
          entity_type: entityType, entity_id: entityId, details } });
    } catch { /* audit failure must not lose the main operation; RLS still guards data */ }
  }
  async createClient(data) {
    this.require("clients.create");
    const rows = await this.request(this.rest("clients"), {
      method: "POST", headers: { Prefer: "return=representation" },
      body: { ...clientRow(data, this.operator.id), created_by: this.operator.id },
    });
    const target = clientView(rows[0]);
    await this.syncPendencies(target.id, target.data);
    await this.history("client.created", target.id, { name: target.data.nome || "" }, "client", target.id);
    return target;
  }
  async saveClient(id, data, action = "triage.updated") {
    this.require("clients.edit");
    const rows = await this.request(this.rest("clients", `id=eq.${encodeURIComponent(id)}`), {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: clientRow(data, this.operator.id),
    });
    if (!rows?.length) throw new HttpError(404, "cliente não encontrado");
    const target = clientView(rows[0]);
    await this.syncPendencies(id, target.data);
    await this.history(action, id, { progress: target.progress, pendencies: target.pendencias }, "client", id);
    return target;
  }
  async insertMessage(clientId, role, text, operatorName = "") {
    const rows = await this.request(this.rest("messages"), {
      method: "POST", headers: { Prefer: "return=representation" },
      body: { client_id: clientId, operator_id: role === "user" ? this.operator.id : null,
        role, operator_name: operatorName || (role === "user" ? this.operator.name || this.operator.email : ""),
        channel: "chat", text },
    });
    return rows[0];
  }
  async recordExchange(clientId, operatorName, userText, reply) {
    const rows = await this.request(this.rest("messages"), {
      method: "POST", headers: { Prefer: "return=representation" },
      body: [
        { client_id: clientId, operator_id: this.operator.id, role: "user",
          operator_name: operatorName || this.operator.name || this.operator.email,
          channel: "chat", text: userText },
        { client_id: clientId, operator_id: null, role: "assistant",
          operator_name: "", channel: "chat", text: reply },
      ],
    });
    return rows[0].id;
  }
  async messages(clientId) {
    this.require("clients.view");
    return this.request(this.rest("messages",
      `client_id=eq.${encodeURIComponent(clientId)}&select=id,role,operator_name,text,created_at&order=created_at.asc,id.asc`));
  }
  async recentHistory(clientId) {
    if (!clientId) return [];
    const rows = await this.request(this.rest("messages",
      `client_id=eq.${encodeURIComponent(clientId)}&select=role,operator_name,text,created_at&order=created_at.desc,id.desc&limit=12`));
    return [...rows].reverse();
  }
  pendingSession(body) { return `${this.operator.id}:${String(body.sessionId || "default").slice(0, 80)}`; }
  async getPendingName(body) {
    const rows = await this.request(this.rest("pending_client_creations",
      `session_key=eq.${encodeURIComponent(this.pendingSession(body))}&select=name,expires_at`));
    if (!rows?.length || new Date(rows[0].expires_at) < new Date()) return "";
    return rows[0].name || "";
  }
  async setPendingName(body, name) {
    await this.request(this.rest("pending_client_creations"), {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: { session_key: this.pendingSession(body), operator_id: this.operator.id, name,
        expires_at: new Date(Date.now() + 30 * 60000).toISOString() },
    });
  }
  async clearPendingName(body) {
    await this.request(this.rest("pending_client_creations",
      `session_key=eq.${encodeURIComponent(this.pendingSession(body))}`),
      { method: "DELETE", headers: { Prefer: "return=minimal" } });
  }
  async saveAttachments(target, messageId, files) {
    this.require("documents.upload");
    // Prepara tudo localmente antes de qualquer escrita: se um arquivo
    // estiver inválido, nada é salvo pela metade.
    const prepared = [];
    for (const f of files) {
      if (!f.dataBase64) throw new HttpError(400,
        `Arquivo original ausente: ${f.name || "documento"}. Anexe o arquivo novamente.`);
      const bytes = decodeBase64(f.dataBase64);
      if (bytes.length > 25 * 1024 * 1024) throw new HttpError(413, `Arquivo muito grande: ${f.name}`);
      const type = classifyDoc(f.name, f.text || "");
      prepared.push({ f, bytes, type, requirement: REQUIREMENT_BY_DOC[type] || null,
        sha: await sha256Hex(bytes) });
    }
    // Duas leituras no total (não duas por arquivo): documentos existentes
    // para idempotência/versão e pendências abertas para baixar.
    const [existingDocs, openPendencies] = await Promise.all([
      this.request(this.rest("documents",
        `client_id=eq.${target.id}&deleted_at=is.null&select=id,sha256,requirement_code,version,uploaded_at&order=uploaded_at.asc`)),
      this.request(this.rest("pendencies",
        `client_id=eq.${target.id}&status=eq.aberta&select=id,code`)),
    ]);
    const bySha = new Map((existingDocs || []).filter(d => d.sha256).map(d => [d.sha256, d]));
    const versionByRequirement = new Map();
    for (const d of existingDocs || []) if (d.requirement_code)
      versionByRequirement.set(d.requirement_code, (versionByRequirement.get(d.requirement_code) || 0) + 1);
    const openByCode = new Map((openPendencies || []).map(p => [p.code, p.id]));
    const uploadedByName = this.requestedOperator && this.operator.name &&
        this.requestedOperator.toLowerCase() !== this.operator.name.toLowerCase()
      ? `${this.requestedOperator} (${this.operator.name})`
      : this.operator.name || this.operator.email;
    const notes = [], rowsToInsert = [], uploadedPaths = [];
    try {
      for (const item of prepared) {
        const { f, bytes, type, requirement, sha } = item;
        const title = target.data.docs.find(d => d.id === type)?.title || type;
        if (bySha.has(sha)) {
          // Idempotente: mesmo arquivo já guardado neste cliente não sobe
          // de novo nem cria documento duplicado num reenvio.
          notes.push(`${f.name}: já estava guardado neste cliente como “${title || "documento"}”; não dupliquei.`);
          continue;
        }
        const version = requirement ? (versionByRequirement.get(requirement) || 0) + 1 : 1;
        if (requirement) versionByRequirement.set(requirement, version);
        const resolvedPendencyId = requirement ? openByCode.get(requirement) || null : null;
        if (resolvedPendencyId) openByCode.delete(requirement);
        const pendencyResolution = !requirement ? "tipo_nao_classificado"
          : resolvedPendencyId ? "pendencia_baixada" : "sem_pendencia_aberta_para_requisito";
        const pendencyReason = !requirement
          ? "Tipo não identificado com segurança; nenhuma pendência foi baixada."
          : resolvedPendencyId
            ? "Documento vinculado à pendência aberta correspondente."
            : "Não havia pendência aberta para este requisito no momento do upload (já resolvida ou triagem completa); nenhuma pendência nova foi baixada.";
        const storagePath = `${target.id}/${crypto.randomUUID()}-${safeName(f.name)}`;
        await this.request(`/storage/v1/object/client-documents/${storagePath.split("/").map(encodeURIComponent).join("/")}`, {
          method: "POST", raw: true, body: bytes,
          headers: { "content-type": f.mime || "application/octet-stream", "x-upsert": "false" },
        });
        uploadedPaths.push(storagePath);
        bySha.set(sha, { id: null });
        rowsToInsert.push({
          client_id: target.id, message_id: messageId, requirement_code: requirement,
          resolved_pendency_id: resolvedPendencyId, doc_type: type || "nao_classificado",
          classification: type || "", status: "recebido",
          storage_bucket: "client-documents", storage_path: storagePath,
          original_name: String(f.name || "documento"), organized_name: safeName(f.name),
          mime_type: String(f.mime || ""), size_bytes: bytes.length, sha256: sha,
          extracted_text: String(f.text || "").slice(0, 30000),
          uploaded_by: this.operator.id, uploaded_by_name: uploadedByName,
          version, duplicate_of_document_id: null,
          metadata: { original_stored: true, duplicate: false,
            requirement_code: requirement,
            pendency_resolution: pendencyResolution,
            pendency_resolution_reason: pendencyReason },
        });
        notes.push(type
          ? `${f.name}: identificado como “${title}”, original guardado no cliente, ${resolvedPendencyId ? "pendência baixada" : "sem pendência aberta para baixar neste requisito"}.`
          : `${f.name}: original guardado no cliente, mas tipo não identificado com segurança; pendência mantida para conferência.`);
      }
      if (rowsToInsert.length) {
        // Um insert em lote para todos os documentos e um para o histórico.
        const inserted = await this.request(this.rest("documents"), {
          method: "POST", headers: { Prefer: "return=representation" }, body: rowsToInsert,
        });
        try {
          await this.request(this.rest("history"), {
            method: "POST", headers: { Prefer: "return=minimal" },
            body: inserted.map(doc => ({ client_id: target.id, operator_id: this.operator.id,
              action: "document.uploaded", entity_type: "document", entity_id: doc.id,
              details: { document_id: doc.id, doc_type: doc.doc_type,
                requirement_code: doc.requirement_code, duplicate_of: null,
                original_stored: true } })),
          });
        } catch { /* auditoria não desfaz documento já guardado */ }
      }
    } catch (e) {
      // Sem órfãos no bucket se qualquer etapa do lote falhar.
      for (const storagePath of uploadedPaths) {
        try {
          await this.request(`/storage/v1/object/client-documents/${storagePath.split("/").map(encodeURIComponent).join("/")}`,
            { method: "DELETE", raw: true });
        } catch { /* mantém o erro original */ }
      }
      throw e;
    }
    return notes;
  }
  async documents(clientId) {
    this.require("clients.view");
    return this.request(this.rest("documents",
      `client_id=eq.${encodeURIComponent(clientId)}&deleted_at=is.null&select=id,doc_type,classification,status,original_name,mime_type,size_bytes,uploaded_by_name,uploaded_at,version,duplicate_of_document_id,requirement_code,storage_path&order=uploaded_at.desc`));
  }
  async documentsForReprocess(clientId) {
    this.require("clients.view");
    return this.request(this.rest("documents",
      `client_id=eq.${encodeURIComponent(clientId)}&deleted_at=is.null&select=id,doc_type,classification,original_name,extracted_text,uploaded_at&order=uploaded_at.asc`));
  }
  async downloadDocument(clientId, documentId) {
    this.require("documents.download");
    const rows = await this.request(this.rest("documents",
      `id=eq.${encodeURIComponent(documentId)}&client_id=eq.${encodeURIComponent(clientId)}&deleted_at=is.null&select=*`));
    const doc = rows?.[0];
    if (!doc) throw new HttpError(404, "documento não encontrado neste cliente");
    if (!doc.storage_path) throw new HttpError(404, "documento antigo sem arquivo original guardado");
    const response = await this.request(
      `/storage/v1/object/client-documents/${doc.storage_path.split("/").map(encodeURIComponent).join("/")}`,
      { raw: true });
    await this.history("document.downloaded", clientId, { document_id: doc.id }, "document", doc.id);
    return { doc, response };
  }
  async operators() {
    this.require("operators.manage");
    return this.request(this.rest("operators", "select=*&order=created_at.asc"));
  }
  async updateOperator(id, patch) {
    this.require("operators.manage");
    const allowed = {};
    for (const k of ["name","role","permissions","active"]) if (k in patch) allowed[k] = patch[k];
    if (allowed.active === false) { allowed.deactivated_at = new Date().toISOString(); allowed.deactivated_by = this.operator.id; }
    if (allowed.active === true) { allowed.deactivated_at = null; allowed.deactivated_by = null; }
    const rows = await this.request(this.rest("operators", `id=eq.${encodeURIComponent(id)}`), {
      method: "PATCH", headers: { Prefer: "return=representation" }, body: allowed,
    });
    await this.history("operator.updated", null, { operator_id: id, fields: Object.keys(allowed) }, "operator", id);
    return rows[0];
  }
  async generalMessages() {
    this.require("general_chat.use");
    return this.request(this.rest("general_messages",
      `operator_id=eq.${this.operator.id}&select=id,role,text,knowledge_entry_ids,created_at&order=created_at.desc&limit=50`)).then(rows=>Array.isArray(rows)?[...rows].reverse():rows);
  }
  async addGeneralMessage(role, text, knowledgeIds = [], metadata = {}) {
    this.require("general_chat.use");
    const rows = await this.request(this.rest("general_messages"), {
      method: "POST", headers: { Prefer: "return=representation" },
      body: { operator_id: this.operator.id, role, text, knowledge_entry_ids: knowledgeIds, metadata },
    });
    return rows[0];
  }
  async memories() {
    this.require("general_chat.use");
    try {
      return await this.request(this.rest("assistant_memories",
        `active=eq.true&or=(scope.eq.company,operator_id.eq.${this.operator.id})&select=id,scope,key,content,source,created_by,created_at,updated_at&order=updated_at.desc&limit=50`));
    } catch { return []; }
  }
  async saveMemory({key, content, scope = "operator"}) {
    this.require("general_chat.use");
    const existing = (await this.memories()).find(m => m.key === key && m.scope === scope);
    const body = { scope, key, content, source: "operador",
      operator_id: scope === "operator" ? this.operator.id : null,
      operator_name: this.operator.name || "", created_by: this.operator.name || "",
      active: true, updated_at: new Date().toISOString() };
    if (existing) {
      const rows = await this.request(this.rest("assistant_memories", `id=eq.${existing.id}`),
        { method: "PATCH", headers: { Prefer: "return=representation" }, body });
      return rows[0];
    }
    const rows = await this.request(this.rest("assistant_memories"),
      { method: "POST", headers: { Prefer: "return=representation" }, body });
    return rows[0];
  }
  async forgetMemory(match) {
    this.require("general_chat.use");
    const needle = String(match || "").toLowerCase();
    const rows = (await this.memories()).filter(m =>
      !needle || m.content.toLowerCase().includes(needle) ||
      m.key.toLowerCase().includes(needle.replace(/\s+/g, "_")));
    for (const m of rows) {
      await this.request(this.rest("assistant_memories", `id=eq.${m.id}`),
        { method: "PATCH", body: { active: false, updated_at: new Date().toISOString() } });
    }
    return rows.length;
  }
  // Base com centenas de entradas: pagina até o fim (200/página), sem
  // truncar entradas gerais de precedência menor. Ordem estável com id.
  async knowledgePages(baseQuery) {
    const pageSize = 200, all = [];
    for (let offset = 0; offset < pageSize * 25; offset += pageSize) {
      const rows = await this.request(this.rest("knowledge_entries",
        `${baseQuery}&limit=${pageSize}&offset=${offset}`));
      if (!Array.isArray(rows) || !rows.length) break;
      all.push(...rows);
      if (rows.length < pageSize) break;
    }
    return all;
  }
  async searchKnowledge(query, embedding = null, parsed = null) {
    this.require("knowledge.view");
    const today = new Date().toISOString().slice(0, 10);
    const current = r => r.status === "active" && r.approved_at &&
      (!r.valid_from || r.valid_from <= today) && (!r.valid_until || r.valid_until >= today);
    let semantic = [];
    if (Array.isArray(embedding) && embedding.length === 1024) {
      try {
        semantic = await this.request("/rest/v1/rpc/match_knowledge", {
          method: "POST",
          body: { query_embedding: `[${embedding.join(",")}]`, match_count: 20 },
        });
      } catch { semantic = []; }
    }
    const normalize = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const stem = term => term.replace(/(oes|aes)$/,"ao").replace(/s$/,"");
    const stop = new Set(["qual","quais","como","quando","onde","quem","quanto","para","pelo","pela","sobre","entre","deve","devem","fazer","esta","esse","essa","isso","uma","uns","umas","das","dos","que","com","sem","por","ser","sao"]);
    const baseTerms = [...new Set(normalize(query).split(/[^a-z0-9]+/)
      .filter(t => t.length > 2 && !stop.has(t)).map(stem))];
    const synonyms = { falta:["pendencia","incompleto","faltando"], faltando:["pendencia","incompleto"],
      precedencia:["hierarquia","ordem"], fonte:["precedencia"], pasta:["estrutura","organizacao"],
      organizar:["estrutura","pasta"], documento:["pendencia"] };
    const terms = [...new Set([...baseTerms,
      ...baseTerms.flatMap(t => synonyms[t] || [])])].slice(0, 12);
    const rowsAll = await this.knowledgePages(
      "status=eq.active&approved_at=not.is.null&select=id,bank,product,topic,subject,title,question,content,valid_from,valid_until,source_id,source_name,source_type,source_url,source_precedence,approved_by,approved_at,status&order=source_precedence.asc.nullslast,updated_at.desc,id.asc");
    const pq = parsed || parseKnowledgeQuery(query);
    // Filtro rígido banco+produto+campo: Help Card estruturado primeiro,
    // sem regra geral/leilão/outro banco poluindo a resposta.
    if (pq.field === "fgts") {
      return rowsAll.filter(current)
        .filter(r => /fgts/.test(normalize(`${r.topic} ${r.subject}`)) && (r.source_precedence ?? 99) <= 2)
        .map(r => ({ ...r, score: 100 - (r.source_precedence ?? 6) }))
        .sort((a,b)=>b.score-a.score).slice(0,12);
    }
    if (pq.bank && pq.field) {
      return rowsAll.filter(current)
        .filter(r => normalize(r.bank) === normalize(pq.bank) &&
          knowledgeProductMatches(r, pq.product) && extractKnowledgeField(r, pq.field))
        .map(r => ({ ...r, score: 100 - (r.source_precedence ?? 6) * 5 }))
        .sort((a,b)=>b.score-a.score || (a.source_precedence??99)-(b.source_precedence??99))
        .slice(0,8);
    }
    const rows = rowsAll;
    // Banco citado na pergunta: trecho de outro banco não entra; entrada
    // geral (sem banco) continua valendo e a do banco certo ganha peso.
    const BANK_PATTERNS = [
      ["caixa", /\bcaixa\b/], ["itau", /\bitau\b/], ["inter", /\binter\b/],
      ["bradesco", /\bbradesco\b/], ["santander", /\bsantander\b/],
      ["brb", /\bbrb\b/], ["banco do brasil", /\b(banco do brasil|b\. ?brasil|bb)\b/],
    ];
    const askedBank = (BANK_PATTERNS.find(([, re]) => re.test(normalize(query))) || [])[0] || null;
    const entryBank = r => normalize(r.bank || "").replace(/^b\. ?brasil$/, "banco do brasil");
    const bankOk = r => !askedBank || !entryBank(r) || entryBank(r) === askedBank;
    const scored = rows.filter(current).filter(bankOk).map(r => {
      const fields = [
        [normalize(r.title), 12], [normalize(r.subject || r.topic), 14],
        [normalize(r.question), 6], [normalize(`${r.bank || ""} ${r.product || ""}`), 5],
        [normalize(r.content), 1],
      ];
      let score = 0;
      for (const term of terms) {
        for (const [hay, weight] of fields) {
          const hits = hay.split(term).length - 1;
          if (hits) score += weight * Math.min(hits, weight === 1 ? 2 : 2);
        }
      }
      const title = normalize(r.title);
      const titleHits = baseTerms.filter(t => title.includes(t)).length;
      score += titleHits * 14;
      if (baseTerms.length > 1 && titleHits === baseTerms.length) score += 18;
      if (baseTerms.length > 1 && baseTerms.every(t => normalize(r.content).includes(t))) score += 4;
      if (askedBank && entryBank(r) === askedBank) score += 25;
      // Tema/assunto batendo com a pergunta pesa mais que trecho solto.
      const topicText = normalize(`${r.topic || ""} ${r.subject || ""}`);
      score += baseTerms.filter(t => topicText.includes(t)).length * 6;
      // Assunto exato da pergunta (ex.: "Taxa") na frente de "regra geral".
      const subjectText = normalize(r.subject || "");
      score += baseTerms.filter(t => subjectText.includes(t)).length * 20;
      if (/regra geral/.test(subjectText)) score -= 8;
      // Título/conteúdo com o tema como seção ("Taxa:", "— Taxa") na frente.
      const titleText = normalize(r.title);
      score += baseTerms.filter(t =>
        new RegExp(`(^|[^a-z])${t}([^a-z]|$)`).test(titleText) &&
        !titleText.includes("regra geral")).length * 8;
      score += baseTerms.filter(t =>
        normalize(r.content).includes(t + ":")).length * 10;
      // Precedência de fonte desempata: Help Card (1) antes de geral (6),
      // sem atropelar relevância de tema/banco.
      score += Math.max(0, 7 - (r.source_precedence ?? 6)) * 1.5;
      return { ...r, score };
    }).filter(r => r.score > 0).sort((a, b) => b.score - a.score ||
      (a.source_precedence ?? 99) - (b.source_precedence ?? 99));
    const byId = new Map(rows.map(r => [r.id, r]));
    const merged = new Map();
    for (const r of semantic.filter(current).filter(bankOk)) {
      if ((r.similarity ?? 0) >= 0.35)
        merged.set(r.id, { ...(byId.get(r.id) || {}), ...r,
          source_name: r.source_name || byId.get(r.id)?.source_name,
          score: Math.max(0, ((r.similarity || 0) - 0.35) * 40) +
            (askedBank && entryBank(r) === askedBank ? 25 : 0) });
    }
    for (const r of scored) {
      const old = merged.get(r.id);
      merged.set(r.id, old ? { ...old, ...r, score: old.score + r.score } : r);
    }
    return [...merged.values()].sort((a, b) => b.score - a.score ||
      (a.source_precedence ?? 99) - (b.source_precedence ?? 99)).slice(0, 8);
  }
  async knowledge() {
    this.require("knowledge.view");
    return this.knowledgePages("select=*&order=bank.asc.nullslast,topic.asc,updated_at.desc,id.asc");
  }
  async saveKnowledge(entry, embedding = null) {
    this.require("knowledge.edit");
    const body = { bank: entry.bank || null, product: entry.product || null,
      topic: entry.topic || "geral", subject: entry.subject || entry.topic || "geral",
      title: entry.title, question: entry.question || "", content: entry.content,
      status: entry.approved ? (entry.status === "archived" ? "archived" : "active") : "draft",
      source_name: entry.source_name || null,
      source_type: entry.source_type || null, source_url: entry.source_url || null,
      source_precedence: entry.source_precedence || null,
      valid_from: entry.valid_from || null, valid_until: entry.valid_until || null,
      anonymized: !!entry.anonymized,
      ...(Array.isArray(embedding) && embedding.length === 1024
        ? { embedding: `[${embedding.join(",")}]` } : {}),
      metadata: { ...(entry.metadata || {}), embedding_model: embedding ? "@cf/baai/bge-m3" : null },
      approved_by: entry.approved ? this.operator.id : null,
      approved_at: entry.approved ? new Date().toISOString() : null,
      updated_by: this.operator.id };
    if (entry.id) {
      const rows = await this.request(this.rest("knowledge_entries", `id=eq.${encodeURIComponent(entry.id)}`), {
        method: "PATCH", headers: { Prefer: "return=representation" }, body });
      return rows[0];
    }
    const rows = await this.request(this.rest("knowledge_entries"), {
      method: "POST", headers: { Prefer: "return=representation" },
      body: { ...body, created_by: this.operator.id } });
    return rows[0];
  }
}

export class D1Store {
  constructor(env) { this.mode = "d1-legacy"; this.env = env; this.operator = null; }
  can() { return true; }
  require() {}
  async health() {
    const { results } = await this.env.DB.prepare("SELECT COUNT(*) AS n FROM clients").all();
    return { ok: true, db: true, mode: this.mode, clients: results[0]?.n ?? 0 };
  }
  async allClients() {
    let { results } = await this.env.DB.prepare("SELECT id,data FROM clients ORDER BY updated_at DESC,id DESC").all();
    if (!results.length) {
      const marina = { ...emptyClient(), nome: "Marina Exemplo da Silva", origem: "Indicação de corretor",
        estadoCivil: "Casado(a)", composicaoRenda: "Só o 1º proponente", conjugeRenda: "Não",
        renda: "11000", tipoRenda: "CLT", cidade: "Recife/PE", valorImovel: "500000",
        entrada: "150000", prazo: "360", isExample: true,
        observacoes: "Cliente fictícia de teste. Chegou pelo WhatsApp, indicação de corretor." };
      await this.env.DB.prepare("INSERT INTO clients(data) VALUES(?)").bind(JSON.stringify(marina)).run();
      ({ results } = await this.env.DB.prepare("SELECT id,data FROM clients ORDER BY id DESC").all());
    }
    return results.map(r => { const data = normalizeClientData(JSON.parse(r.data));
      return { id: r.id, data, progress: progress(data), pendencias: pendencias(data).length, pendenciasList: pendencias(data) }; });
  }
  async createClient(data) {
    const r = await this.env.DB.prepare("INSERT INTO clients(data) VALUES(?)").bind(JSON.stringify(data)).run();
    return { id: r.meta.last_row_id, data };
  }
  async saveClient(id, data) {
    await this.env.DB.prepare("UPDATE clients SET data=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
      .bind(JSON.stringify(data), +id).run();
    return { id, data, progress: progress(data), pendencias: pendencias(data).length, pendenciasList: pendencias(data) };
  }
  async insertMessage(clientId, role, text, operatorName = "") {
    const r = await this.env.DB.prepare("INSERT INTO messages(client_id,role,operator,text) VALUES(?,?,?,?)")
      .bind(+clientId, role, String(operatorName || ""), text).run();
    return { id: r.meta.last_row_id };
  }
  async recordExchange(clientId, operatorName, userText, reply) {
    const user = await this.insertMessage(clientId, "user", userText, operatorName);
    await this.insertMessage(clientId, "assistant", reply, "");
    return user.id;
  }
  async messages(clientId) {
    const { results } = await this.env.DB.prepare(
      "SELECT id,role,operator AS operator_name,text,created_at FROM messages WHERE client_id=? ORDER BY id")
      .bind(+clientId).all();
    return results;
  }
  async recentHistory(clientId) {
    if (!clientId) return [];
    const { results } = await this.env.DB.prepare(
      "SELECT role,operator,text,created_at FROM messages WHERE client_id=? ORDER BY id DESC LIMIT 12")
      .bind(+clientId).all();
    return [...results].reverse();
  }
  pendingSession(body) { return String(body.sessionId || body.operator || "default").slice(0, 120); }
  async getPendingName(body) {
    const { results } = await this.env.DB.prepare("SELECT name FROM pending_client_creations WHERE session_key=?")
      .bind(this.pendingSession(body)).all();
    return results[0]?.name || "";
  }
  async setPendingName(body, name) {
    await this.env.DB.prepare("INSERT INTO pending_client_creations(session_key,name) VALUES(?,?) ON CONFLICT(session_key) DO UPDATE SET name=excluded.name,created_at=CURRENT_TIMESTAMP")
      .bind(this.pendingSession(body), name).run();
  }
  async clearPendingName(body) {
    await this.env.DB.prepare("DELETE FROM pending_client_creations WHERE session_key=?")
      .bind(this.pendingSession(body)).run();
  }
  async saveAttachments(target, messageId, files) {
    const notes = [];
    for (const f of files) {
      const type = classifyDoc(f.name, f.text || "");
      await this.env.DB.prepare("INSERT INTO attachments(client_id,message_id,name,mime,size,doc_type,extracted_text) VALUES(?,?,?,?,?,?,?)")
        .bind(+target.id, messageId, String(f.name || ""), String(f.mime || ""), +f.size || 0,
          type, String(f.text || "").slice(0, 30000)).run();
      if (type) {
        const doc = target.data.docs.find(d => d.id === type);
        notes.push(`${f.name}: identificado como “${doc?.title || type}”, pendência baixada.`);
      } else notes.push(`${f.name}: recebido, mas tipo não identificado com segurança; pendência mantida para conferência.`);
    }
    return notes;
  }
  async history() {}
  async documents() { return []; }
  async documentsForReprocess(clientId) {
    const { results } = await this.env.DB.prepare(
      "SELECT id,doc_type,name AS original_name,extracted_text FROM attachments WHERE client_id=? ORDER BY id")
      .bind(+clientId).all();
    return results;
  }
  async operators() { return []; }
  async updateOperator() { throw new HttpError(400, "login Supabase não configurado"); }
  async generalMessages() { return []; }
  async memories() { return []; }
  async saveMemory() { return null; }
  async forgetMemory() { return 0; }
  async addGeneralMessage() { throw new HttpError(400, "login Supabase não configurado"); }
  async searchKnowledge() { return []; }
  async knowledge() { return []; }
  async saveKnowledge() { throw new HttpError(400, "login Supabase não configurado"); }
}
