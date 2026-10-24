import { Controller, Get, Patch } from '@nestjs/common';

const base = 'o';

@Controller({ path: 'orders' })
export class OrdersController {
  @Get('/open/')
  open() {}

  @Patch(base)
  update() {}
}
