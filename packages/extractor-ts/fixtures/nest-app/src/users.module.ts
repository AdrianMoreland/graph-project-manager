import { UsersController } from './users.controller.js';
import { Module, forwardRef } from '@nestjs/common';
import { OrdersModule } from './orders.module.js';

@Module({ imports: [forwardRef(() => OrdersModule)], controllers: [UsersController] })
export class UsersModule {}
