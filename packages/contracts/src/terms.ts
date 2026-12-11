/**
 * Versão vigente do termo de consentimento do cadastro (LGPD art. 11, I e II, "a" e "d").
 * Gravada em `User.termsVersion` junto com `termsAcceptedAt`. O servidor define a versão;
 * o cliente nunca a informa. Ao alterar o texto abaixo, incremente a versão.
 */
export const CURRENT_TERMS_VERSION = 'v2.0';

/**
 * O vínculo com a igreja revela convicção religiosa, dado pessoal sensível (LGPD art. 5º, II).
 * O texto explicita a finalidade exclusivamente eclesiástica e interna.
 */
export const REGISTRATION_TERMS_TEXT =
  'Declaro que sou membro ou frequentador desta igreja e consinto, de forma específica e destacada, ' +
  'com o tratamento dos meus dados pessoais, inclusive daqueles que revelam minha vinculação religiosa, ' +
  'exclusivamente para a finalidade eclesiástica e interna de organizar escalas e comunicar os ministérios ' +
  '(LGPD, art. 11). Os dados não são compartilhados com terceiros nem usados para fins comerciais. ' +
  'Posso corrigir meus dados, pedir cópia ou exclusão e revogar este consentimento a qualquer momento ' +
  'pelo meu perfil ou falando com a liderança.';
