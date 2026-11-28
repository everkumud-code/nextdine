import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './modules/app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.enableShutdownHooks();
  const config = app.get(ConfigService);
  const origins = (config.get<string>('CORS_ORIGINS') ?? '').split(',').map(v => v.trim()).filter(Boolean);
  app.setGlobalPrefix('api/v1');
  app.enableCors({ origin: origins.length ? origins : false, credentials: true });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
  await app.listen(Number(config.get<string>('API_PORT') ?? '4000'), '0.0.0.0');
}
void bootstrap();
