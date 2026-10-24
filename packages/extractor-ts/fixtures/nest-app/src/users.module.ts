import { Module, forwardRef } from '@nestjs/common';
import { OrdersModule } from './orders.module.js';

@Module({ imports: [forwardRef(() => OrdersModule)] })
export class UsersModule {}
