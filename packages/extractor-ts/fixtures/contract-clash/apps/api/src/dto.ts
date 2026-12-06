import { createZodDto } from 'nestjs-zod';
import { userSchema } from '@cc/contracts';
import { auditSchema as audit } from '../../admin/src/schemas';
import { z } from 'zod';

const localSchema = z.object({ note: z.string() });

export class UserDto extends createZodDto(userSchema) {}
export class AuditDto extends createZodDto(audit) {}
export class NoteDto extends createZodDto(localSchema) {}
