import { Controller, Get, Post, UseGuards } from '@nestjs/common';

class RolesGuard {}
class AdminGuard {}
const Public = () => () => undefined;

@UseGuards(RolesGuard)
@Controller('guarded')
export class GuardedController {
  @Public()
  @Get('open')
  open() {}

  @UseGuards(AdminGuard)
  @Post('admin')
  admin() {}
}
