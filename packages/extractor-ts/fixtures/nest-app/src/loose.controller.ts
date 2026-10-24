import { Controller, Get } from '@nestjs/common';

@Controller()
export class LooseController {
  @Get('health')
  health() {}
}
