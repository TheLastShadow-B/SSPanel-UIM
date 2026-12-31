/**
 * What access can be granted for, module by module, and the levels each one has. Edit includes read.
 * Records cannot be changed, so there is no level that would allow it.
 */
export const modules = {
  nodes: ['read', 'edit'],
  probes: ['read', 'edit'],
  customers: ['read', 'edit'],
  sales: ['read', 'edit'],
  money: ['read', 'edit'],
  support: ['read', 'edit'],
  content: ['read', 'edit'],
  mail: ['read', 'edit'],
  records: ['read'],
  settings: ['read', 'edit'],
  secrets: ['read', 'edit'],
  system: ['read', 'edit'],
} as const;

export type Module = keyof typeof modules;
export type Level = 'read' | 'edit';

/** One module and a level that it has. */
export type Scope = { [M in Module]: { readonly module: M; readonly level: (typeof modules)[M][number] } }[Module];
