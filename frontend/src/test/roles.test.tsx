import {render,screen,fireEvent,cleanup} from '@testing-library/react';
import {MemoryRouter,Route,Routes} from 'react-router-dom';
import {afterEach,expect,it,vi} from 'vitest';
import {useAuthStore} from '@/stores/authStore';
import {LoginGuard,RoleDashboard,AdminOnly} from '@/App';

vi.mock('@/pages/ResponseBoard',()=>({default:()=> <p>Assigned responses</p>}));
vi.mock('@/pages/AdminDashboard',()=>({default:()=> <p>Administration</p>}));
afterEach(()=>{
  cleanup();
  history.replaceState({},'', '/');
  useAuthStore.setState({operator:null,isAuthenticated:false});
});
function open(path:string){
  history.replaceState({},'',path);
  render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/login" element={<LoginGuard/>}/>
    <Route path="/admin/login" element={<LoginGuard/>}/>
    <Route path="/dashboard" element={<RoleDashboard/>}/>
    <Route path="/map" element={<AdminOnly>Internal map</AdminOnly>}/>
  </Routes></MemoryRouter>);
}
it('redirects guests away from the map and switches hospital fields',()=>{
  open('/map');
  const select=screen.getByRole('combobox');
  expect(screen.getAllByRole('option')).toHaveLength(4);
  fireEvent.change(select,{target:{value:'HOSPITAL'}});
  expect(screen.getByLabelText('Hospital name')).toBeTruthy();
  expect(screen.queryByText('Internal map')).toBeNull();
});
it('keeps the administrator form separate',()=>{
  open('/admin/login');
  expect(screen.getByText('ADMIN LOGIN')).toBeTruthy();
  expect(screen.queryByRole('combobox')).toBeNull();
});
it.each(['HOSPITAL','AMBULANCE','POLICE','FIRE_BRIGADE','ADMIN'] as const)('redirects signed-in %s accounts',role=>{
  useAuthStore.setState({isAuthenticated:true,operator:{role} as NonNullable<ReturnType<typeof useAuthStore.getState>['operator']>});
  open('/login');
  expect(screen.getByText('Assigned responses')).toBeTruthy();
  expect(!!screen.queryByText('Administration')).toBe(role==='ADMIN');
});
