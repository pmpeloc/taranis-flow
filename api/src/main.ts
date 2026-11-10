import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // La app web (otro origen) llama a la API desde el navegador.
  app.enableCors();
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
