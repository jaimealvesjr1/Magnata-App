import { useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';

export default function LoginBanco() {
  const { salaId } = useParams();
  const navigate = useNavigate();
  const [pin, setPin] = useState('');

  const handleAuth = (e: React.FormEvent) => {
    e.preventDefault();
    
    // VALIDAÇÃO DA SENHA MESTRA DO ESTADO
    if (pin === '2525') {
      sessionStorage.setItem(`bank_auth_${salaId}`, 'true');
      navigate(`/banco/${salaId}`);
    } else {
      alert("Chave de Segurança Incorreta. Acesso Negado ao Tesouro.");
      setPin('');
    }
  };

  return (
    <div className="bg-slate-950 text-white min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-slate-900 rounded-[2.5rem] shadow-2xl overflow-hidden border border-slate-800 relative">
        
        {/* Detalhe estético de autoridade */}
        <div className="absolute top-0 inset-x-0 h-1 bg-linear-to-r from-emerald-400 to-teal-500"></div>

        <div className="p-10 text-center">
          <div className="w-20 h-20 bg-slate-800 rounded-2xl mx-auto flex items-center justify-center text-4xl shadow-inner mb-6 border border-slate-700">
            🏛️
          </div>
          <h1 className="text-2xl font-black uppercase tracking-tight text-white">Banco Central</h1>
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-400 mt-2">
            Terminal de Autoridade Mestra
          </p>
        </div>

        <div className="px-10 pb-10">
          <form onSubmit={handleAuth} className="space-y-6">
            <div className="text-center">
              <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest mb-3">
                Token de Segurança
              </label>
              <input 
                type="password" 
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').substring(0,4))}
                inputMode="numeric" 
                required 
                autoFocus
                placeholder="****"
                className="w-full text-center text-4xl font-black font-mono tracking-[1rem] p-5 bg-slate-950 rounded-2xl border border-slate-800 text-emerald-400 focus:border-emerald-500 outline-none transition-all placeholder-slate-900 shadow-inner"
              />
            </div>
            
            <button type="submit" className="w-full py-5 bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-2xl shadow-lg shadow-emerald-900/20 transition-all active:scale-95 uppercase text-xs tracking-widest">
              Desbloquear Sistema
            </button>
            
            <Link to="/" className="block text-center text-[10px] font-black text-slate-600 hover:text-slate-400 uppercase tracking-widest transition-colors mt-4">
              &larr; Voltar ao Início
            </Link>
          </form>
        </div>
      </div>
    </div>
  );
}
