import { createZodDto } from 'nestjs-zod';
import { createUserBody, userSchema } from '@fx/contracts';

export class UserDto extends createZodDto(userSchema) {}
export class CreateUserDto extends createZodDto(createUserBody) {}
export class IdleDto extends createZodDto(userSchema) {}
export class OddDto extends createZodDto(buildSchema()) {}
declare function buildSchema(): never;
