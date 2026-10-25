import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ZodSerializerDto } from 'nestjs-zod';
import { CreateUserDto, UserDto } from './dto.js';

@Controller('users')
export class UsersController {
  @Get()
  @ZodSerializerDto(UserDto)
  list(@Query() query: { page: string }) {}

  @Post()
  @ZodSerializerDto(UserDto)
  create(@Body() body: CreateUserDto) {}

  @Post('raw')
  raw(@Body() body: { x: string }) {}

  @Get('named')
  @ZodSerializerDto(UserDto)
  named(@Body('field') field: string) {}
}
