import { Processor, Process, OnQueueActive, OnQueueCompleted } from '@nestjs/bull';
import { Job } from 'bull';
import { Logger } from '@nestjs/common';

@Processor('messageQueue')
export class MessageProcessor {
  private readonly logger = new Logger(MessageProcessor.name);

  @Process('processMessage')
  async handleMessageProcessing(job: Job) {
    const { userId, sessionId, message } = job.data;
    
    this.logger.log(`Processing message for user ${userId}, session ${sessionId}`);
    
    // Process the incoming message
    // You can add your business logic here
    
    return { success: true, processedAt: new Date() };
  }

  @OnQueueActive()
  onActive(job: Job) {
    this.logger.log(`Processing job ${job.id} of type ${job.name}`);
  }

  @OnQueueCompleted()
  onCompleted(job: Job, result: any) {
    this.logger.log(`Job ${job.id} completed with result:`, result);
  }
}