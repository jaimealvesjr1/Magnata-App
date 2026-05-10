import propriedadesData from '../data/propriedades.json';
import type { Jogador, Propriedade } from '../types';

export const formatBRL = (valor: number | undefined): string => {
  if (valor === undefined) return '0';
  return valor.toLocaleString('pt-BR');
};

export const calcularPatrimonio = (jogador: Jogador): number => {
  if (!jogador) return 0;
  
  const properties = propriedadesData as Record<string, Propriedade>;
  
  const valorImoveis = (jogador.inventario || []).reduce((acc: number, key: string) => {
    return acc + (properties[key]?.preco || 0);
  }, 0);
  
  const valorLicitacoes = (jogador.licitacoes || []).reduce((acc: number, key: string) => {
    return acc + (properties[key]?.preco || 0);
  }, 0);
  
  return (jogador.saldo || 0) + (jogador.poupanca || 0) + valorImoveis + valorLicitacoes;
};

export const gerarCodigoSala = (): string => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
};
