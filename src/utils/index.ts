import propriedadesData from '../data/propriedades.json';
import type { Jogador, Propriedade } from '../types';

const propDataTyped = propriedadesData as Record<string, Propriedade>;

export const formatBRL = (value: number | undefined) => {
  if (value === undefined) return '0,00';
  return value.toLocaleString('pt-BR');
};

export const calcularValorInflacionado = (valorBase: number | undefined, indice: number | undefined) => {
  if (valorBase === undefined) return 0;
  return Math.floor(valorBase * (indice || 1.0));
};

export const calcularPatrimonio = (jogador: Jogador, inflacao: number = 1.0) => {
  let total = jogador.saldo || 0;
  total += jogador.poupanca || 0;

  const todasPropriedades = [...(jogador.inventario || []), ...(jogador.licitacoes || [])];
  
  todasPropriedades.forEach(propKey => {
    const prop = propDataTyped[propKey];
    if (prop) total += calcularValorInflacionado(prop.preco, inflacao);
  });

  return total;
};

export const gerarCodigoSala = () => {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
};
