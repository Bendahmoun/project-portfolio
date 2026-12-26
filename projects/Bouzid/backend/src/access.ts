// Scope comes from trusted database roles, never user-editable Auth metadata.
export type BusinessScope = 'shop' | 'online';
export function businessScopes(roles: readonly string[]): BusinessScope[] {
  if (roles.includes('shop_worker')) return ['shop'];
  if (roles.includes('owner') || roles.includes('shop_online_operator')) return ['shop', 'online'];
  const scopes: BusinessScope[] = [];
  if (roles.some(r => ['shop_owner', 'physical_operator', 'provider', 'stock_manager', 'viewer'].includes(r))) scopes.push('shop');
  if (roles.includes('digital_operator')) scopes.push('online');
  return scopes;
}
export function canAccessChannel(scopes: readonly BusinessScope[], channel: string): boolean {
  return scopes.includes(channel === 'shop' ? 'shop' : 'online');
}

// A worker role always wins over accidentally combined broader roles.
export function actorPermissions(roles:readonly string[],permissions:readonly string[]):Set<string>{
 return new Set(roles.includes('shop_worker')?permissions.filter(p=>['worker.read','worker.sell','worker.submit'].includes(p)):permissions);
}
