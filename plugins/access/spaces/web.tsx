/**
 * Spaces' web front end. In the sidebar, the spaces you reach as a tree:
 * each a link to its page, with what other front ends show under it once
 * unfolded (`spaceSidebar`: its latest chats), making a new one, and those
 * archived, apart and folded; over it, invitations to you, to join or
 * decline (and on home, through chat's `home` resource). A space's page
 * (`/space/<id>`): its header, then the tabs front ends add (`spaceTabs`),
 * of which this one adds Members (who's in it, by kind: people, agents as
 * chat shows them, spaces; inviting, and the invitations waiting; requests
 * to join) and Settings (its name, which agent answers its new chats,
 * archiving it, leaving it). Adding to a space is one surface
 * (`space.invite`): People, then the kinds other front ends add
 * (`spaceInvite`: team's Agents). And the side panel beside a chat (the
 * web shell's `panel`): the chat's space, its tabs compact. A message
 * refused for naming agents that don't answer in its space (chat's
 * `refusals`, `not_here`): who, and adding them there to send it.
 *
 * In the command palette (the web shell's `palette`): spaces to go to, what
 * to do with the one you're in, a new one, and invitations; and the space
 * picker every "Move to…" opens (`space.pick`, a step's View). The resource
 * kinds are in contract.ts. Add it beside the web shell.
 *
 * Where the app serves many orgs, two sections of the org's page (the web
 * shell's `orgSettings`): About (its name, renamed by its owners; your role;
 * what its owners and admins can see) and Members (its people and their
 * roles; for its owners and admins, inviting by email, the invitations
 * waiting, changing roles and taking someone out, handing over the spaces
 * only they managed). Owners and admins reach every space; the sidebar
 * lists the ones they're in, and the rest of the org's apart.
 *
 * On the rail, the sidebar folded (the web shell's), the spaces in use are a
 * face each (`spaces.rail`), and invitations one mark (`invitations.rail`).
 */
import { definePlugin, type Plugin } from "../../../runtime/mod.ts";
import { PROFILE } from "./shared/names.ts";
import { invitationsRailView, invitationsView } from "./views/web/invitations.tsx";
import { invitedView } from "./views/web/invited.tsx";
import { invitingView } from "./views/web/inviting.tsx";
import { membersView } from "./views/web/members.tsx";
import { notHereView } from "./views/web/not-here.tsx";
import { orgAboutView } from "./views/web/org-about.tsx";
import { orgMembersView } from "./views/web/org-members.tsx";
import { spacesPaletteView } from "./views/web/palette.tsx";
import { spacePanelView } from "./views/web/panel.tsx";
import { spacePickView } from "./views/web/pick.tsx";
import { settingsView } from "./views/web/settings.tsx";
import { spaceView } from "./views/web/space.tsx";
import { spacesRailView, spacesView } from "./views/web/spaces.tsx";
import { say } from "./views/web/words.ts";

export const spacesWeb: Plugin = definePlugin({
  name: "spaces-web",
  requires: ["spaces", "web-shell"],
  views: {
    "web.spaces": spacesView,
    "spaces.rail": spacesRailView,
    space: spaceView,
    "space.panel": spacePanelView,
    "space.members": membersView,
    "space.settings": settingsView,
    "space.invite": invitingView,
    "space.pick": spacePickView,
    "spaces.palette": spacesPaletteView,
    invitations: invitationsView,
    "invitations.rail": invitationsRailView,
    "invitations.home": invitedView,
    "space.not-here": notHereView,
    "org.about": orgAboutView,
    "org.members": orgMembersView,
  },
  resources: {
    // Where people's names are, for Views here too: a browser loads only front ends.
    names: { people: { collection: PROFILE } },
    sidebar: {
      invitations: { view: "invitations", order: 3, rail: "invitations.rail" },
      spaces: {
        get title() {
          return say("spacesGroup");
        },
        view: "web.spaces",
        order: 10,
        rail: "spaces.rail",
      },
    },
    spaceTabs: {
      // Settings: the space itself ("General"), then its sections, in a menu beside them.
      settings: {
        get title() {
          return say("settings");
        },
        view: "space.settings",
        icon: "settings",
        order: 90,
        get own() {
          return say("general");
        },
        menu: "side",
      },
      members: {
        get title() {
          return say("members");
        },
        view: "space.members",
        icon: "users",
        under: "settings",
        order: 10,
      },
    },
    panel: {
      view: "space.panel",
      on: ["thread"],
      get title() {
        return say("space");
      },
    },
    palette: { spaces: { view: "spaces.palette", order: 10 } },
    home: { invitations: { view: "invitations.home", order: 10 } },
    refusals: { not_here: { view: "space.not-here" } },
    orgSettings: {
      about: {
        get title() {
          return say("aboutLabel");
        },
        view: "org.about",
        icon: "info",
        order: 10,
      },
      members: {
        get title() {
          return say("members");
        },
        view: "org.members",
        icon: "users",
        order: 20,
        roles: ["owner", "admin", "finance", "member"],
      },
    },
  },
});
