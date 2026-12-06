import { z } from 'zod';

export const userSchema = z.object({ id: z.string() });
export const roleSchema = z.object({ name: z.string() });
