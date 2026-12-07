/** Sidebar groups — same grouping and labels as our earlier POS. Each link shows
 *  only to roles that have its permission (the earlier POS filters the menu by role). */
export interface NavItem { key: string; text: string; path: string; perm: string | null }
export interface NavGroup { label: string; items: NavItem[] }

export const NAV: NavGroup[] = [
 {
  "label": "",
  "items": [
   {
    "key": "dash",
    "text": "Dashboard",
    "path": "/app",
    "perm": "reports.view"
   },
   {
    "key": "myday",
    "text": "My day",
    "path": "/app/myday",
    "perm": null
   }
  ]
 },
 {
  "label": "Service",
  "items": [
   {
    "key": "pos",
    "text": "Point of Sale",
    "path": "/app/pos",
    "perm": "sell"
   },
   {
    "key": "tables",
    "text": "Waiting List",
    "path": "/app/waiting",
    "perm": "sell"
   },
   {
    "key": "kitchen",
    "text": "Kitchen",
    "path": "/app/kitchen",
    "perm": "kitchen.tickets"
   },
   {
    "key": "deposits",
    "text": "Deposits",
    "path": "/app/deposits",
    "perm": "sell"
   }
  ]
 },
 {
  "label": "Sales & money",
  "items": [
   {
    "key": "sales",
    "text": "Sales",
    "path": "/app/sales",
    "perm": "reports.view"
   },
   {
    "key": "credit",
    "text": "Credit Sales",
    "path": "/app/credit",
    "perm": "sell"
   },
   {
    "key": "missed",
    "text": "Add Missed Sales",
    "path": "/app/missed-sales",
    "perm": "approve"
   },
   {
    "key": "expenses",
    "text": "Expenses",
    "path": "/app/expenses",
    "perm": "approve"
   },
   {
    "key": "conc",
    "text": "Concessions",
    "path": "/app/concessions",
    "perm": "reports.view"
   },
   {
    "key": "rent",
    "text": "Tenants & Rent",
    "path": "/app/rent",
    "perm": "reports.view"
   },
   {
    "key": "accounts",
    "text": "Accounts",
    "path": "/app/accounts",
    "perm": "reports.view"
   }
  ]
 },
 {
  "label": "Stock",
  "items": [
   {
    "key": "inventory",
    "text": "Inventory",
    "path": "/app/menu",
    "perm": "stock.view"
   },
   {
    "key": "count",
    "text": "Stock Count",
    "path": "/app/stock-count",
    "perm": "stock.edit"
   },
   {
    "key": "damaged",
    "text": "Damaged Products",
    "path": "/app/damaged",
    "perm": "stock.edit"
   },
   {
    "key": "suppliers",
    "text": "Supplier Management",
    "path": "/app/suppliers",
    "perm": "stock.edit"
   },
   {
    "key": "transfer",
    "text": "Branch Transfers",
    "path": "/app/transfers",
    "perm": "stock.edit"
   }
  ]
 },
 {
  "label": "People",
  "items": [
   {
    "key": "customers",
    "text": "Customers",
    "path": "/app/customers",
    "perm": "sell"
   },
   {
    "key": "staff",
    "text": "Staff Management",
    "path": "/app/staff",
    "perm": "staff.manage"
   }
  ]
 },
 {
  "label": "Marketing",
  "items": [
   {
    "key": "promo",
    "text": "Promotions",
    "path": "/app/promotions",
    "perm": "menu.edit"
   },
   {
    "key": "social",
    "text": "Social Media",
    "path": "/app/social",
    "perm": "menu.edit"
   }
  ]
 },
 {
  "label": "Insights",
  "items": [
   {
    "key": "reports",
    "text": "Reports",
    "path": "/app/reports",
    "perm": "reports.view"
   },
   {
    "key": "history",
    "text": "History",
    "path": "/app/history",
    "perm": "reports.view"
   }
  ]
 },
 {
  "label": "System",
  "items": [
   {
    "key": "settings",
    "text": "Admin",
    "path": "/app/admin",
    "perm": "settings.manage"
   },
   {
    "key": "plan",
    "text": "Plan & Billing",
    "path": "/app/billing",
    "perm": "billing.manage"
   }
  ]
 }
];

export function navFor(permissions: string[]): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.perm || permissions.includes(i.perm)) })).filter((g) => g.items.length);
}

export function findNav(pathname: string): { group: string; item: NavItem } | null {
  if (pathname === '/app/end-day') return { group: 'Service', item: { key: 'end', text: 'End of Day', path: pathname, perm: 'day.end' } };
  for (const g of NAV) for (const item of g.items) if (item.path === pathname) return { group: g.label, item };
  return null;
}
