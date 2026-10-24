import { Module } from '@nestjs/common';

@Module({})
export class ConfigModule {
  static forRoot(options: { debug: boolean }) {
    return { module: ConfigModule, providers: [{ provide: 'OPTIONS', useValue: options }] };
  }
}
