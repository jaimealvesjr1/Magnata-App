import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Home from './pages/Home';
import PainelBanco from './pages/PainelBanco';
import PainelJogador from './pages/PainelJogador';
import LoginBanco from './pages/LoginBanco';
import LoginJogador from './pages/LoginJogador';
import { Toaster } from 'react-hot-toast';

export default function App() {
  return (
    <BrowserRouter>
    <Toaster position="top-center" reverseOrder={false} />
      <Routes>
        {/* Rota Raiz: Painel Central do Estado (Dashboard) */}
        <Route path="/" element={<Home />} />
        
        {/* Rota de Entrada para os Jogadores (Mobile) */}
        <Route path="/login" element={<LoginJogador />} />
        <Route path="/jogador/:salaId/:jogadorId" element={<PainelJogador />} />
        
        {/* Acesso do Estado à partida específica */}
        <Route path="/banco/login/:salaId" element={<LoginBanco />} />
        <Route path="/banco/:salaId" element={<PainelBanco />} />
        
        {/* Acesso do Jogador à sua conta dentro da partida */}
        <Route path="/jogador/:salaId/:jogadorId" element={<PainelJogador />} />
      </Routes>
    </BrowserRouter>
  );
}
