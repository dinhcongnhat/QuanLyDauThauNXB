import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Production frontend calls the API on the same origin through Nginx.
  const configuredOrigins = [
    process.env.APP_URL,
    ...(process.env.CORS_ALLOWED_ORIGINS || '').split(','),
  ].filter((value): value is string => Boolean(value?.trim()));
  app.enableCors({ origin: configuredOrigins.map((value) => new URL(value).origin) });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  app.setGlobalPrefix('api');

  // Trust Nginx reverse proxy headers (X-Forwarded-For / X-Forwarded-Proto)
  const httpAdapter = app.getHttpAdapter();
  const instance = httpAdapter.getInstance();
  instance.disable('x-powered-by');
  if (typeof instance?.set === 'function') {
    instance.set('trust proxy', 1);
  }

  const port = process.env.PORT || 4000;
  await app.listen(port);
  console.log(`Backend running on http://localhost:${port}`);
}
bootstrap();
