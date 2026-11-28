import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OrdersController } from './orders.controller';
import { KitchenController } from './kitchen.controller';
import { OrdersService } from './orders.service';
@Module({imports:[AuthModule],controllers:[OrdersController,KitchenController],providers:[OrdersService]})
export class OrdersModule {}
