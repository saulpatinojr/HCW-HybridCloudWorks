// Which notes each caller may write, and what a write may hold. guard.mjs asks
// checkCall before it passes a tool call on.

import { AGENTS, READERS, UNNAMED } from "./agents.mjs"

export const SITE = "Site"
export const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v)

export const READ_TOOLS = new Set([
  "vault_read_note", "vault_list_notes", "vault_search", "vault_search_by_tag",
  "vault_search_by_folder", "vault_search_by_property", "vault_list_tags",
  "vault_recent_notes", "vault_list_property_keys", "vault_list_property_values",
  "vault_get_backlinks", "vault_get_outgoing_links", "vault_find_orphans",
])
const CREATE_TOOL = "vault_write_note"
const PROPERTIES_TOOL = "vault_update_properties"
const EDIT_TOOLS = new Set([
  "vault_patch_note", "vault_replace_in_note", "vault_replace_span",
  "vault_insert_at_anchor", PROPERTIES_TOOL,
])

// Catches common key formats. It is a safety net, not a guarantee.
const SECRET_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/, /\bgithub_pat_[A-Za-z0-9_]{40,}\b/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/, /\bxox[abeprs]-[A-Za-z0-9-]{10,}\b/,
  /\bhcwk_[A-Za-z0-9_-]{8,}\b/, /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /\bAccountKey=[A-Za-z0-9+/=]{40,}/, /\b\d{3}-\d{2}-\d{4}\b/,
]

/** A plain "Folder/Note.md" path, or null. Refuses anything that could be read two ways. */
export const cleanPath = (p) => {
  if (typeof p !== "string" || p.length > 300 || !p.endsWith(".md")) return null
  if (p !== p.normalize("NFC") || /[\\\p{C}]/u.test(p)) return null
  const parts = p.split("/")
  const bad = (s) => s === "" || s !== s.trim() || s.startsWith(".") || /^[^\p{L}\p{N}]/u.test(s)
  return parts.some(bad) ? null : p
}

/** "edit": create, replace and change. "create": new notes only. null: read only. */
export const accessFor = (agent, path) => {
  // The site writes as the owner, and only where the owner's direction goes.
  if (agent === SITE) return path.startsWith("From Owner/") ? "edit" : null
  // Whoever isn't one of the two that write has nowhere to write.
  if (!AGENTS.includes(agent)) return null
  if (path === `${agent}/Now.md` || path.startsWith(`${agent}/Notes/`)) return "edit"
  if (path.startsWith(`${agent}/Log/`)) return "create"
  if (path.startsWith("Decisions/") || path.startsWith("Projects/")) return "create"
  return null
}

const readOnly = ({ agent, path }) => agent === SITE
  ? `The site may read ${path} but not write it. It writes only in From Owner/.`
  : `${agent} may read ${path} but not write it. Write under ${agent}/, or add a new note in Decisions/ or Projects/.`

// Each looks at one thing and gives the reason to refuse, or a falsy value.
// Asked in this order, and the first reason ends it, so each may count on the
// ones above it.
const REFUSALS = [
  (c) => READERS.includes(c.agent) && `${c.agent} may read every note here, but not add, change or delete one. Don't look for another way. If something should be noted, tell the owner.`,
  (c) => c.agent === UNNAMED && "The vault can't tell which agent this sign-in belongs to, so it may only read. Try once more in a minute. If that doesn't help, tell the owner that this app has to be signed out and approved again with the agent's own key.",
  (c) => !c.writesOn && "This vault is read-only for now. The owner turns writing on.",
  (c) => !c.isCreate && !EDIT_TOOLS.has(c.name) && `${c.name} is turned off in this vault.`,
  (c) => !c.args && "Arguments are missing.",
  (c) => !c.path && 'Use a plain path such as "Koda/Log/2027-01-05 0930 Title.md".',
  (c) => !c.access && readOnly(c),
  (c) => c.access === "create" && (!c.isCreate || c.args.overwrite)
    && `${c.path} is part of the history, so it can't be changed. Add a new note that links to it.`,
  (c) => c.args.template !== undefined && "Templates are off. Send the full note.",
  (c) => c.args.properties !== undefined && !isObject(c.args.properties) && "properties must be an object.",
  (c) => SECRET_PATTERNS.some((re) => re.test(JSON.stringify(c.args)))
    && "This looks like it holds a key, token or ID number. Nothing was saved. Leave it out and try again.",
  (c) => c.isCreate && String(c.args.body ?? "").trimStart().startsWith("---")
    && "Send properties in the properties field, not at the top of the body.",
]

/** The author comes from the credential, not from what the agent says. */
const withAuthor = (agent, properties = {}) => {
  const others = Object.entries(properties).filter(([key]) => !["agent", "via"].includes(key.toLowerCase()))
  return { ...Object.fromEntries(others), ...(agent === SITE ? { via: "Admin portal" } : { agent }) }
}

/** Returns { args } to forward, or { refuse } with a reason the agent can act on. */
export const checkCall = (agent, name, rawArgs, writesOn = true) => {
  if (READ_TOOLS.has(name)) return { args: rawArgs }
  const args = isObject(rawArgs) ? { ...rawArgs } : null
  const path = cleanPath(args?.path)
  const call = { agent, name, args, path, writesOn, isCreate: name === CREATE_TOOL, access: path && accessFor(agent, path) }
  for (const refusal of REFUSALS) {
    const refuse = refusal(call)
    if (refuse) return { refuse }
  }
  if (call.isCreate || name === PROPERTIES_TOOL) args.properties = withAuthor(agent, args.properties)
  return { args, path }
}
