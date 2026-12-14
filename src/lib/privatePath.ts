/** Pages that must never appear in analytics, visitor intelligence, owner alerts or the consent banner: the admin dashboard and the private client quotation view. */
export const isPrivatePath = (path: string): boolean => /^\/(admin|q)(\/|$|\?|#)/.test(path);
