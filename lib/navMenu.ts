/** The app menu (JA-05): every item with a one-line explanation, and the
 *  shorter menu clients get: Get started, Overview, Context Manager, Coding
 *  agents (with the Sandbox inside it), AI models, the AgentSq Plugin,
 *  Prompts, Competitors, Sources & Pages as one item, Fix list and Sessions.
 *  Approvals and Experiments are the admin's; they reach a client only when
 *  switched on for them (ADM-05, both off by default). AI models is off by
 *  default since 17 Dec (SC-13: test on coding agents only) and can be
 *  switched on per client. Admin, team and read-only
 *  staff keep the full menu.
 *
 *  Pages left out of the client menu still open from inside the pages that
 *  hold them (the Sandbox from Coding agents, Pages from Sources).
 *
 *  Pure, so the sidebar, the command palette and Get started agree. */

import type { FeatureSet } from "./clientFeatures";
import { featureForHref } from "./clientFeatures";

// The report menu uses document navigation for these routes. A delayed
// client router transition could otherwise leave the previous report visible.
const REPORT_ROUTES = new Set(["/overview", "/prompts", "/competitors", "/sources", "/sessions"]);

export function isReportRoute(href: string): boolean {
  return REPORT_ROUTES.has(href.split(/[?#]/, 1)[0]);
}

export interface NavItem {
  label: string;
  href: string;
  /** What the page is for, in one line. */
  description: string;
  /** The label clients see, when it differs (an item that holds two pages). */
  clientLabel?: string;
  /** In the client menu. */
  client: boolean;
  /** Other pages this item stands for in the client menu (highlighted with it). */
  clientIncludes?: string[];
}

export const NAV_MENU: NavItem[] = [
  { label: "Get started", href: "/get-started", client: true, description: "A short guide to AgentSq and to each part of this menu." },
  { label: "Overview", href: "/overview", client: true, description: "How often coding agents install your product, where you lose, and the fixes to do first." },
  { label: "Context Manager", href: "/context-manager", client: true, description: "How the agents' choices change with the tech stack of the company asking." },
  {
    label: "Coding agents",
    href: "/coding-agents",
    client: true,
    clientIncludes: ["/agentsq-sandbox"],
    description: "Results for each coding agent and the model behind it, plus the AgentSq Sandbox.",
  },
  { label: "AI models", href: "/models", client: true, description: "The same prompts answered by AI models in a chat, rather than by coding agents." },
  { label: "AgentSq Sandbox", href: "/agentsq-sandbox", client: false, description: "Run a study prompt in your own Claude or ChatGPT and compare the answer." },
  { label: "AgentSq Plugin", href: "/agentsq-plugin", client: true, description: "Bring AgentSq's results and fixes into your own Claude or ChatGPT." },
  { label: "Prompts", href: "/prompts", client: true, description: "The developer prompts the agents are given, by scenario. You can edit them or add your own." },
  { label: "Competitors", href: "/competitors", client: true, description: "Who wins instead of you, how often, and why the agents chose them." },
  {
    label: "Sources",
    clientLabel: "Sources & Pages",
    href: "/sources",
    client: true,
    clientIncludes: ["/pages"],
    description: "The sites and pages the agents read before choosing, and which ones favour a rival.",
  },
  { label: "Pages", href: "/pages", client: false, description: "The pages agents read most, and what they installed after reading them." },
  { label: "Fix list", href: "/fixes", client: true, description: "The changes most likely to get you installed, with the evidence behind each and its progress." },
  { label: "Approvals", href: "/approvals", client: true, description: "Actions waiting for sign-off before they go out, such as a published draft or a message." },
  { label: "Sessions", href: "/sessions", client: true, description: "Every agent session in the study: the prompt, what it read and what it installed." },
  { label: "Experiments", href: "/experiments", client: true, description: "Before-and-after tests of a change, to see whether it moved the install rate." },
];

/** The items one viewer sees, in menu order: the client menu for a client
 *  (with their feature switches applied), everything for staff. */
export function menuFor(isClient: boolean, features: FeatureSet): (NavItem & { shownLabel: string })[] {
  return NAV_MENU.filter((item) => {
    if (isClient && !item.client) return false;
    const feature = featureForHref(item.href);
    return !feature || features[feature];
  }).map((item) => ({ ...item, shownLabel: isClient ? (item.clientLabel ?? item.label) : item.label }));
}

/** Whether a menu item is the current page, including the pages it holds for a client. */
export function isMenuItemActive(item: NavItem, pathname: string, isClient: boolean): boolean {
  const paths = [item.href, ...(isClient ? (item.clientIncludes ?? []) : [])];
  return paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
