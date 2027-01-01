/** The panel that is the control, and the one that is looked at. */
export const sides = ['old', 'new'] as const;
export type Side = (typeof sides)[number];
