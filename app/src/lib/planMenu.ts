// Menu item and group shapes shared by the menus (see navItems.ts for the Practice menu itself).
export type MenuItem = { key: string; label: string; to: string; badge?: number };
export type MenuGroup = { label: string; items: MenuItem[] };
