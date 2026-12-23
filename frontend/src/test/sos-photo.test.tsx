import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import LandingPage from '@/pages/LandingPage';
import api from '@/services/api';

const stop = vi.fn();
const camera = vi.fn();
const file = new File(['photo'], 'scene.jpg', {type:'image/jpeg'});

beforeEach(()=>{
  vi.stubGlobal('navigator', {
    geolocation:{getCurrentPosition:(success:PositionCallback)=>success({coords:{latitude:18,longitude:73}} as GeolocationPosition)},
    mediaDevices:{getUserMedia:camera}
  });
  vi.stubGlobal('URL', {createObjectURL:()=> 'blob:preview',revokeObjectURL:vi.fn()});
  vi.spyOn(api,'post').mockResolvedValue({data:{status:'PENDING',id:'example'}});
  render(<LandingPage/>);
  fireEvent.click(screen.getByText('SOS'));
});
afterEach(()=>{ cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

async function submit(){
  await screen.findByAltText('Selected incident photo');
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Send photo and location'));
  await screen.findByText(/Reference example/);
  const body=vi.mocked(api.post).mock.calls[0][1] as FormData;
  expect(body.get('latitude')).toBe('18');
  expect(body.get('longitude')).toBe('73');
  expect(body.getAll('emergencyImage')).toHaveLength(1);
  expect((body.get('emergencyImage') as File).size).toBe(file.size);
}

it('allows gallery selection without a camera permission prompt',async()=>{
  expect(screen.getByText('Send photo and location')).toBeDisabled();
  const input=screen.getByLabelText('Choose gallery photo');
  expect(input).not.toHaveAttribute('capture');
  const clicked=vi.spyOn(input,'click');
  fireEvent.click(screen.getByText('Upload from gallery'));
  expect(clicked).toHaveBeenCalled();
  fireEvent.change(input,{target:{files:[file]}});
  await submit();
  expect(camera).not.toHaveBeenCalled();
});

it('captures a frame and stops the stream before submitting',async()=>{
  camera.mockResolvedValue({getTracks:()=>[{stop}]});
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:vi.fn()} as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype,'toBlob').mockImplementation(cb=>cb(file));
  fireEvent.click(screen.getByText('Take photo'));
  const video=document.querySelector('video')!;
  await waitFor(()=>expect(video.srcObject).toBeTruthy());
  fireEvent.loadedData(video);
  fireEvent.click(screen.getByLabelText('Capture photo'));
  await submit();
  expect(stop).toHaveBeenCalled();
});

it('releases a stream granted after closing the camera',async()=>{
  camera.mockResolvedValue({getTracks:()=>[{stop}]});
  fireEvent.click(screen.getByText('Take photo'));
  fireEvent.click(screen.getByLabelText('Close camera'));
  await waitFor(()=>expect(stop).toHaveBeenCalled());
  expect(screen.getByText('Upload from gallery')).toBeEnabled();
});
