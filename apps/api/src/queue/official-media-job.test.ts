import {describe,expect,it} from 'vitest';
import {isPlatformJob} from './platform-job-validation';
import {describeQueueFailure} from './queue-failure-metadata';
import {describeDeadLetterPayload} from './dead-letter-metadata';

describe('official media queue payload',()=>{
  it('accepts only the opaque durable job UUID and type',()=>{
    const job={type:'process_official_media',jobId:'11111111-1111-4111-8111-111111111111'};
    expect(isPlatformJob(job)).toBe(true);
    expect(isPlatformJob({...job,authorId:'spoof'})).toBe(false);
    expect(isPlatformJob({...job,jobId:'../unsafe'})).toBe(false);
    expect(describeQueueFailure(job,1)).toMatchObject({jobType:'process_official_media',payloadValid:true});
    expect(describeDeadLetterPayload({...job,bytes:'secret'})).toEqual({jobType:'process_official_media',payloadValid:false});
  });
});
