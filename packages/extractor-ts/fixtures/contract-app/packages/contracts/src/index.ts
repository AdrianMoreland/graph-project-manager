import { z } from 'zod';

export const userSchema = z.object({ id: z.string() });
export const createUserBody = z.object({ email: z.string() });
export const orphanSchema = z.object({ x: z.number() });
export const label = 'not a schema';
export const accountSchema = z
  .object({
    id: z.number(),
    balance: z.string(),
    active: z.boolean(),
    nickname: z.string().optional(),
  })
  .extend({ extra: z.string(), owner: userSchema.nullable().optional() });
export const spreadSchema = z.object({ ...userSchema.shape, more: z.string() });
export const ghostSchema = z.object({ id: z.string() });
