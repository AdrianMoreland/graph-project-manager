import { z } from 'zod';

// Same name as the shared schema, but a local form schema the API never sees.
export const userSchema = z.object({ email: z.string() });
export const loginSchema = z.object({ password: z.string() });
