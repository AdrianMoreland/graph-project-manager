import { Module } from '@nestjs/common';
import { PostsModule } from './posts/posts.module.js';
import { UsersModule } from './users/users.module.js';

@Module({ imports: [UsersModule, PostsModule] })
export class AppModule {}
