import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { AuthPage, History, Profile, Saved } from './account.js';
import { AdminLayout, AdminOverview, AdminSearches, AdminSystem, AdminUsers, ModerationQueue } from './admin.js';
import { Home, Results } from './search.js';
import { StorePage } from './store.js';
import { AppProvider, Empty, Offline, Protected, ShopperLayout } from './ui.js';
import './styles.css';

function Policy({ terms = false }: { terms?: boolean }) {
  return <section className="shell section legal"><h1>{terms?'Terms of use':'Privacy'}</h1>
    {terms?<><p>where2buy helps you identify physical stores. Contact businesses directly to confirm product, price, opening hours and stock. Purchases are made with the seller.</p><p>Submit only your own honest observations and links you have permission to share. Contributions are moderated. Demo listings and prices are fictional.</p></>:
      <><p>Your account, preferences, saved stores, activity and contributions are stored to provide the service. Search history is available to you for up to 90 days unless cleared earlier. Aggregate operations use categories and area context.</p>
        <p>Device location is requested only through the location button and is used for the current search. Precise device coordinates are excluded from saved searches and share links. Live providers receive the inputs they need to carry out your request.</p>
        <p>Export or delete your data from your <Link to="/profile">profile</Link>. Secure cookies maintain your session and protect requests.</p></>}
  </section>;
}
createRoot(document.getElementById('root')!).render(<BrowserRouter><AppProvider><Offline/><Routes>
  <Route element={<ShopperLayout/>}>
    <Route index element={<Home/>}/><Route path="search" element={<Results/>}/><Route path="stores/:id" element={<StorePage/>}/>
    <Route path="login" element={<AuthPage key="login" kind="login"/>}/><Route path="signup" element={<AuthPage key="signup" kind="signup"/>}/>
    <Route path="forgot-password" element={<AuthPage key="forgot" kind="forgot-password"/>}/><Route path="reset-password" element={<AuthPage key="reset" kind="reset-password"/>}/>
    <Route path="verify-email" element={<AuthPage key="verify" kind="verify-email"/>}/><Route path="change-password" element={<AuthPage key="change" kind="change-password"/>}/>
    <Route element={<Protected/>}><Route path="profile" element={<Profile/>}/><Route path="saved" element={<Saved/>}/><Route path="history" element={<History/>}/></Route>
    <Route path="privacy" element={<Policy/>}/><Route path="terms" element={<Policy terms/>}/>
    <Route path="*" element={<div className="shell section"><Empty title="Page not found" description="This address does not lead to a where2buy page." action={<Link className="btn primary" to="/">Back to discover</Link>}/></div>}/>
  </Route>
  <Route element={<Protected admin/>}><Route path="admin" element={<AdminLayout/>}><Route index element={<AdminOverview/>}/>
    <Route path="users" element={<AdminUsers/>}/><Route path="reviews" element={<ModerationQueue key="reviews" kind="reviews"/>}/>
    <Route path="reports" element={<ModerationQueue key="reports" kind="reports"/>}/><Route path="searches" element={<AdminSearches/>}/><Route path="system" element={<AdminSystem/>}/>
  </Route></Route>
</Routes></AppProvider></BrowserRouter>);
