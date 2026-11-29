/**
 * Channels, ready made: a page's plugin that shows a space's threads as
 * channels (Slack-like) instead of chats (ChatGPT-like). A space's few named,
 * long-lived threads, listed by name under it; each added by name, from the
 * list ("Add channel") or the space's header, nowhere else; every space
 * starts with "general", which stays; opening a space goes back to the
 * channel last open there. Routine runs, side work agents started and chats
 * from before are listed apart, under "Other conversations"; renaming one
 * makes it a channel. Same threads either way (shared/threads.ts): only how
 * they're presented changes.
 *
 * ```ts
 * // the page
 * import { chatChannels, chatChannelsPtBR, chatWeb } from "copilotz/plugins/agents/web";
 * await web({ root, plugins: [webShell, chatWeb, spacesWeb, chatChannels] });
 * // in Portuguese, after ptBR: [ptBR, webShell, chatWeb, spacesWeb, chatChannels, chatChannelsPtBR]
 * // the server, so agents keep side work in subthreads
 * chat: { channels: true }
 * ```
 *
 * Its words are chat's and spaces' (`chat.*`, `spaces.*`), said of channels:
 * an app changes any of them after it, as every word.
 */
import { definePlugin, type Plugin } from "../../../runtime/mod.ts";
import type { ThreadsSettings } from "./shared/threads.ts";

const settings: ThreadsSettings = {
  create: "list",
  named: true,
  landing: "last",
  starter: "general",
  replies: "folded",
};

const tab = { view: "chats", icon: "hash", order: 10 };

export const chatChannels: Plugin = definePlugin({
  name: "chat-channels",
  resources: {
    threads: settings,
    spaceTabs: { chats: { ...tab, title: "Channels" } },
    spaceSidebar: { chats: { view: "chats.recent", title: "channels" } },
    words: {
      "chat.addNamed": "Add channel",
      "chat.addNamedTitle": "A new channel in {space}",
      "chat.addNamedPlaceholder": "Its name: what it's for (design, launch, support…)",
      "chat.addNamedNote": "Everyone in {space} sees it, and its agents work there.",
      "chat.addNamedNotePersonal": "Only you see it.",
      "chat.addNamedTo": "Add “{title}”",
      "chat.openNamed": "Open “{title}”, already here",
      "chat.namedList": "Channels",
      "chat.otherThreads": "Other conversations",
      "chat.otherThreadsNote":
        "Routine runs, side work agents started, and chats from before. Rename one to make it a channel.",
      "chat.keptNamed": "Every space keeps this one: it's where the space opens.",
      "chat.landing": "Opening {space}…",
      "chat.newChat": "Untitled",
      "chat.chats": "Channels",
      "chat.allChats": "All channels",
      "chat.latestChats": "Channels",
      "chat.noChatsYet": "No channels yet",
      "chat.noChatsTitle": "No channels here yet",
      "chat.noChatsBody":
        "Add one for each thing this space works on: its agents keep up with it as it goes, and everyone here follows along.",
      "chat.searchChats": { one: "Search {count} channel", other: "Search {count} channels" },
      "chat.searchChatsLabel": "Search channels",
      "chat.noChatsMatch": "No channels match “{search}”.",
      "chat.chatMore": "This channel: more",
      "chat.inThisChat": "In this channel: {names}",
      "chat.missingTitle": "This channel isn't here",
      "chat.archivedTitle": "This channel is archived",
      "chat.archivedNone": "No archived channels here.",
      "chat.thisChat": "this channel",
      "chat.thisChatGroup": "This channel",
      "chat.renameThisChat": "Rename this channel…",
      "chat.moveThisChat": "Move this channel to another space…",
      "chat.archiveThisChat": "Archive this channel",
      "chat.restoreThisChat": "Restore this channel",
      "chat.renameNote": "Everyone who sees this channel sees its new name.",
      "chat.renamePlaceholder": "Its new name",
      "spaces.addNamed": "Add channel",
    },
  },
});

/** The same, in Brazilian Portuguese: after `ptBR` and `chatChannels`, so it has the last word. */
export const chatChannelsPtBR: Plugin = definePlugin({
  name: "chat-channels-pt-br",
  resources: {
    spaceTabs: { chats: { ...tab, title: "Canais" } },
    spaceSidebar: { chats: { view: "chats.recent", title: "canais" } },
    words: {
      "chat.addNamed": "Adicionar canal",
      "chat.addNamedTitle": "Um novo canal em {space}",
      "chat.addNamedPlaceholder": "O nome: para que ele serve (design, lançamento, suporte…)",
      "chat.addNamedNote": "Todos em {space} veem, e os agentes do espaço trabalham nele.",
      "chat.addNamedNotePersonal": "Só você vê.",
      "chat.addNamedTo": "Adicionar “{title}”",
      "chat.openNamed": "Abrir “{title}”, que já existe",
      "chat.namedList": "Canais",
      "chat.otherThreads": "Outras conversas",
      "chat.otherThreadsNote":
        "Execuções de rotinas, trabalhos paralelos que agentes começaram e conversas de antes. Renomeie uma para torná-la um canal.",
      "chat.keptNamed": "Todo espaço mantém este: é onde o espaço abre.",
      "chat.landing": "Abrindo {space}…",
      "chat.newChat": "Sem título",
      "chat.chats": "Canais",
      "chat.allChats": "Todos os canais",
      "chat.latestChats": "Canais",
      "chat.noChatsYet": "Nenhum canal ainda",
      "chat.noChatsTitle": "Nenhum canal aqui ainda",
      "chat.noChatsBody":
        "Adicione um para cada frente deste espaço: os agentes acompanham o andamento, e todos aqui também.",
      "chat.searchChats": { one: "Buscar em {count} canal", other: "Buscar em {count} canais" },
      "chat.searchChatsLabel": "Buscar canais",
      "chat.noChatsMatch": "Nenhum canal corresponde a “{search}”.",
      "chat.chatMore": "Este canal: mais opções",
      "chat.inThisChat": "Neste canal: {names}",
      "chat.missingTitle": "Este canal não está aqui",
      "chat.archivedTitle": "Este canal está arquivado",
      "chat.archivedNone": "Nenhum canal arquivado aqui.",
      "chat.thisChat": "este canal",
      "chat.thisChatGroup": "Este canal",
      "chat.renameThisChat": "Renomear este canal…",
      "chat.moveThisChat": "Mover este canal para outro espaço…",
      "chat.archiveThisChat": "Arquivar este canal",
      "chat.restoreThisChat": "Restaurar este canal",
      "chat.renameNote": "Todos que veem este canal veem o novo nome.",
      "chat.renamePlaceholder": "O novo nome",
      "spaces.addNamed": "Adicionar canal",
    },
  },
});
