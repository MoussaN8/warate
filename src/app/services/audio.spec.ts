import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { AudioService } from './audio';

describe('AudioService', () => {
  let service: AudioService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(AudioService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should start without a current preche and not playing', async () => {
    expect(await firstValueFrom(service.currentPreche$)).toBeNull();
    expect(await firstValueFrom(service.isPlaying$)).toBe(false);
  });

  it('should reset the playback state on stop', async () => {
    const audio = (service as unknown as { audio: HTMLAudioElement }).audio;
    vi.spyOn(audio, 'pause').mockImplementation(() => undefined);

    service.stop();

    expect(service.getCurrentpreche()).toBeNull();
    expect(await firstValueFrom(service.isPlaying$)).toBe(false);
    expect(await firstValueFrom(service.currentTime$)).toBe(0);
    expect(await firstValueFrom(service.duration$)).toBe(0);
  });
});
