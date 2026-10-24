import { Module, forwardRef } from '@nestjs/common';
import { CoreModule } from './core/index.js';
import { UsersModule } from './users.module.js';

@Module({ imports: [forwardRef(() => UsersModule), CoreModule] })
export class OrdersModule {}
