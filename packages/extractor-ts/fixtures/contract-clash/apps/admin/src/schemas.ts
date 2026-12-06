import { z } from 'zod';

export const auditSchema = z.object({ at: z.string() });
