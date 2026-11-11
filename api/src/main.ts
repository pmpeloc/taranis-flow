import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Railway va detrás de un proxy: req.ip toma la IP real de X-Forwarded-For (cupo por IP).
  app.set('trust proxy', true);
  // La app web (otro origen) llama a la API desde el navegador.
  app.enableCors();
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
