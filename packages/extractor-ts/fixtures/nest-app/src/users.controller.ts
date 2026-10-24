import { Controller, Get, Post, Delete, Version } from '@nestjs/common';

@Controller('users')
export class UsersController {
  @Get()
  list() {}

  @Get(':id')
  one() {}

  @Post(['create', 'register'])
  create() {}

  @Version('2')
  @Delete(':id')
  remove() {}
}
