import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';

export const PG_POOL = Symbol('PG_POOL');

@Global()
@Module({
  providers: [{
    provide: PG_POOL,
    inject: [ConfigService],
    useFactory: (config: ConfigService) => new Pool({
      connectionString: config.getOrThrow<string>('DATABASE_URL'),
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      application_name: 'nextdine-api',
    }),
  }],
  exports: [PG_POOL],
})
export class DatabaseModule {}
