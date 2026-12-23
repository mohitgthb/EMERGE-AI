import { hostedDemo } from '@/services/origins';
import ReviewerSidebar from '@/components/ReviewerSidebar';
import SOSCameraModal from '@/components/SOSCameraModal';
import { compressToMaxSize } from '@/lib/imageCompression';
import { useEffect, useRef, useState } from 'react';
import api from '@/services/api';
import { Radio, Camera, ImagePlus, Clock, Phone, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function LandingPage(){
  const localDemo = import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
  const showReviewer = hostedDemo || localDemo || import.meta.env.VITE_REVIEWER_MODE === 'true';
  const reviewerPassword = import.meta.env.VITE_REVIEWER_PASSWORD || (localDemo ? 'emerge123' : 'EmergeDemo@2026');
  const [coords,setCoords]=useState<GeolocationCoordinates>();
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const gallery = useRef<HTMLInputElement>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photo, setPhoto] = useState<Blob>();
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!photo) { setPreview(''); return; }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  async function selectPhoto(image: Blob) {
    setCameraOpen(false);
    setMessage('');
    if (!['image/jpeg','image/png','image/webp'].includes(image.type) || !image.size) {
      setMessage('Choose a JPEG, PNG or WebP photo.');
      return;
    }
    setBusy(true);
    try {
      const limit = 5 * 1024 * 1024;
      const ready = await compressToMaxSize(image, limit);
      if (ready.size > limit) throw new Error('Photo too large');
      setPhoto(ready);
    } catch {
      setMessage('Could not prepare this photo. Try a smaller image.');
    } finally {
      setBusy(false);
    }
  }
  function locate(){
    if (!navigator.geolocation) return setMessage('Location requires a secure browser connection.');
    setBusy(true);
    setMessage('Finding your location...');
    navigator.geolocation.getCurrentPosition(p=>{
      setCoords(p.coords); setBusy(false); setMessage('');
    },()=>{setBusy(false);setMessage('Location unavailable. Allow location access and retry.');},
    {enableHighAccuracy:true,timeout:15000});
  }
  async function send(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();
    if (!coords || !photo || busy) return;
    const body=new FormData(e.currentTarget);
    body.set('emergencyImage', photo, 'incident.' + photo.type.split('/')[1]);
    body.set('latitude',String(coords.latitude));
    body.set('longitude',String(coords.longitude));
    setBusy(true);setMessage('Submitting report...');
    try {
      const {data}=await api.post('/sos/verify',body,{headers:{'Content-Type':undefined},timeout:45000});
      const labels:Record<string,string>={PENDING:'Awaiting manual review. No dispatch confirmed.',QUEUED:'Waiting for one or more available units.',DISPATCHED:'Response units assigned.',REJECTED:'Report declined.'};
      setMessage((data.duplicate?'Existing report ':'Reference ')+data.id+' - '+(labels[data.status]||data.status));
      setPhoto(undefined);
      setCoords(undefined);
    } catch {setMessage('Submission unconfirmed. Check your image (JPEG, PNG or WebP, up to 5 MB) and try again later.');}
    finally {setBusy(false);}
  }
  return (
    <div className="min-h-screen bg-background">
      {cameraOpen && <SOSCameraModal open onCapture={selectPhoto} onClose={()=>setCameraOpen(false)} />}
      <nav className="border-b bg-card/50 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between">
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center glow-primary">
              <Radio className="w-4 h-4 text-primary-foreground" />
            </div>
            <span className="text-sm font-bold tracking-wide text-foreground">EMERGE-AI</span>
          </div>
          <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar">
            <a className="text-sm p-2 text-primary" href="/login">Vehicle / Hospital</a>
            <a className="text-sm p-2" href="/admin/login">Admin</a>
          </div>
        </div>
      </nav>

      <div className={showReviewer ? "mx-auto max-w-7xl lg:grid lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-6 lg:pr-6" : undefined}>
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 grid-ops opacity-20" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-24 text-center relative z-10">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-status-critical/10 border border-status-critical/20 mb-8">
            <span className="w-2 h-2 rounded-full bg-status-critical animate-pulse-glow" />
            <span className="text-xs font-mono text-status-critical">AI-POWERED EMERGENCY RESPONSE</span>
          </div>
          <h1 className="text-5xl md:text-7xl font-black text-foreground tracking-tight leading-tight">
            Every Second<br />
            <span className="text-primary">Counts</span>
          </h1>
          <p className="mt-6 text-lg text-muted-foreground max-w-2xl mx-auto">
            Academic simulation only. For a real emergency contact local emergency services.
          </p>
          <div className="mx-auto mt-10 max-w-md">
            {!coords ? <button disabled={busy} onClick={locate} className="rounded-full bg-red-600 text-white font-bold text-3xl h-40 w-40 shadow-lg">SOS</button> :
              <form onSubmit={send} className="rounded-xl border bg-card p-6 space-y-5 text-left">
                <label>Report type<select className="w-full border rounded-lg bg-background p-3" name="emergencyType">
                  {['ACCIDENT','FIRE','SAFETY','MEDICAL','MULTI'].map(t=><option key={t}>{t}</option>)}
                </select></label>
                {preview && <img className="w-full max-h-64 rounded-lg object-contain bg-muted" src={preview} alt="Selected incident photo" />}
                <div className="grid gap-2 sm:grid-cols-2">
                  <Button type="button" variant="outline" disabled={busy} onClick={()=>setCameraOpen(true)}>
                    <Camera />{photo ? 'Retake photo' : 'Take photo'}
                  </Button>
                  <Button type="button" variant="outline" disabled={busy} onClick={()=>gallery.current?.click()}>
                    <ImagePlus />Upload from gallery
                  </Button>
                </div>
                <input ref={gallery} type="file" hidden accept="image/jpeg,image/png,image/webp" aria-label="Choose gallery photo"
                  onChange={e=>{
                    const file=e.target.files?.[0];
                    e.target.value='';
                    if (file) void selectPhoto(file);
                  }}/>
                <p className="text-xs text-muted-foreground">JPEG, PNG or WebP. Large photos are compressed before sending.</p>
                <Button className="w-full" disabled={busy || !photo}>Send photo and location</Button>
                <Button type="button" variant="ghost" disabled={busy} onClick={()=>{
                  setPhoto(undefined); setMessage(''); setCoords(undefined);
                }}>Cancel</Button>
              </form>}
            <p role="status" className="mt-5 break-words">{message}</p>
          </div>
        </div>
      </section>
      {showReviewer && <ReviewerSidebar password={reviewerPassword} />}
      </div>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-16">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            { icon: AlertTriangle, title: 'AI Detection', desc: 'Photos are checked for accidents. Other reports go to manual review.' },
            { icon: Clock, title: 'Report reference', desc: 'Keep your reference number and check the reported assignment status.' },
            { icon: Phone, title: 'Location sharing', desc: 'Your coordinates are submitted with your photo.' },
          ].map((f) => (
            <div key={f.title} className="rounded-xl border bg-card p-6 space-y-3 hover:border-primary/30 transition-colors">
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <f.icon className="w-5 h-5 text-primary" />
              </div>
              <h3 className="text-sm font-bold text-foreground">{f.title}</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

    </div>
  );
}
