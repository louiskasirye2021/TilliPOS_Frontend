/**
 * Every permission a role can hold. Roles are sets of these, editable by the
 * owner (the earlier POS's fixed admin/waiter/kitchen roles and its "waiters can
 * also…" switches become ticks).
 */
export const PERMISSIONS = [
  'sell',                 // take orders and payments
  'discount.small',       // discounts up to the business's small-discount limit
  'discount.any',
  'sale.void',            // void, reopen or refund a sale
  'stock.view',
  'stock.edit',           // restock, adjust, record damage
  'menu.edit',            // change products and prices
  'day.end',              // end the business day
  'reports.view',
  'staff.manage',
  'settings.manage',
  'approve',              // approve with a manager PIN
  'kitchen.tickets',
  'billing.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const DEFAULT_ROLES: Record<string, Permission[]> = {
  Owner: [...PERMISSIONS],
  Manager: ['sell', 'discount.any', 'sale.void', 'stock.view', 'stock.edit', 'menu.edit', 'day.end', 'reports.view', 'staff.manage', 'approve', 'kitchen.tickets'],
  Cashier: ['sell', 'discount.small', 'stock.view', 'day.end'],
  Waiter: ['sell', 'stock.view'],
  Kitchen: ['kitchen.tickets', 'stock.view'],
  'Stock keeper': ['stock.view', 'stock.edit'],
  Accountant: ['reports.view', 'stock.view'],
};

export function can(perms: readonly string[], p: Permission): boolean {
  return perms.includes(p);
}
