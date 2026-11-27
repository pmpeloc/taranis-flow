import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import type { Request, Response } from 'express';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Railway es un solo salto de proxy: se confía solo en él (con `true` el cliente podría falsear X-Forwarded-For y saltear el cupo por IP).
  app.set('trust proxy', 1);
  // La app web (otro origen) llama a la API desde el navegador.
  app.enableCors();
  // Health check de Railway: responde sin tocar la base.
  app.getHttpAdapter().get('/health', (_req: Request, res: Response) => res.json({ status: 'ok' }));
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
