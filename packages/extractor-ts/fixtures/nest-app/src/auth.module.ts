import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

class JwtGuard {}

@Module({ providers: [{ provide: APP_GUARD, useClass: JwtGuard }] })
export class AuthModule {}
