import { z } from 'zod';

export const userSchema = z.object({ id: z.string() });
export const createUserBody = z.object({ email: z.string() });
export const orphanSchema = z.object({ x: z.number() });
export const label = 'not a schema';
