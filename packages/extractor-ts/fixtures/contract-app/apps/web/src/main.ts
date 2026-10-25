import { userSchema } from '@fx/contracts';

export const parse = (v: unknown) => userSchema.parse(v);
