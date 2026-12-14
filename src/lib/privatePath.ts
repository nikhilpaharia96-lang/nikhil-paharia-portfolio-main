/** Pages that must never appear in analytics, visitor intelligence, owner alerts or the consent banner: the admin dashboard and the private client views of a quotation (/q) or document (/d). */
export const isPrivatePath = (path: string): boolean => /^\/(admin|q|d)(\/|$|\?|#)/.test(path);
