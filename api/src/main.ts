import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Railway es un solo salto de proxy: se confía solo en él (con `true` el cliente podría falsear X-Forwarded-For y saltear el cupo por IP).
  app.set('trust proxy', 1);
  // La app web (otro origen) llama a la API desde el navegador.
  app.enableCors();
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
