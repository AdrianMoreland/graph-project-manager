import { Module, forwardRef } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { ConfigModule } from './config.module.js';
import { CoreModule } from './core/index.js';
import { OrdersModule } from './orders.module.js';
import { UsersModule } from './users.module.js';

const extra = [];

@Module({
  imports: [
    UsersModule,
    CoreModule,
    ConfigModule.forRoot({ debug: true }),
    HttpModule.register({}),
    forwardRef(() => OrdersModule),
    ...extra,
  ],
})
export class AppModule {}
