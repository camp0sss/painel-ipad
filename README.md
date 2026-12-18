# Painel iPad — smart display na nuvem

Painel para iPad 2 (iOS 9.3.5) hospedado no **GitHub Pages**, com backend gratuito em **Cloudflare Worker + KV**.
Funciona sem o PC ligado.

**Link do painel:** https://SEU_USUARIO.github.io/SEU_REPO/

## O que aparece na tela (de cima para baixo)

1. **Clima** compacto com previsão de 5 dias (Open-Meteo) e busca de cidade
2. **Placar** time azul × time vermelho (toque no número marca; `-1` diminui; ao chegar em 100 volta a 0)
3. **Mapa** grande da cidade (tiles do OpenStreetMap montados no próprio iPad; toque abre o app Mapas)
4. **Galeria** grande com fotos alternando a cada 15 s e botão **+ Fotos do iPad**
5. **Agenda** de compromissos (hoje, amanhã, próximos dias)

No topo: relógio grande + **Rádio** (toque no nome da estação para sintonizar).
A página rola para baixo. Configurações no botão de engrenagem (canto superior direito).

## Como funciona

| Recurso | Onde roda |
|---|---|
| Relógio, visual, modo noturno, configurações | No iPad (arquivos estáticos do GitHub Pages) |
| Clima e busca de cidade | Direto do iPad no Open-Meteo (HTTPS/TLS 1.2) |
| Mapa | Direto do iPad nos tiles do OpenStreetMap |
| Rádio | Direto do servidor da rádio (HTTPS); se falhar, o Worker repassa o áudio |
| Placar, agenda e configurações | Salvos no Worker (KV) e compartilhados entre iPad e PC |
| Fotos da galeria/fundo | Enviadas pelo iPad (reduzidas para até 1280 px) e guardadas no Worker (KV) |

O endereço do Worker fica em `index.html`:

```html
<script>
  window.PAINEL_API = 'https://painel-api.SEUSUBDOMINIO.workers.dev';
</script>
```

Sem esse endereço o painel ainda abre, mas salva só no aparelho e não envia fotos.

## Backend (Cloudflare Worker)

`worker.js` é o código do Worker (formato clássico, um único arquivo).
Precisa de um namespace **KV** com o binding chamado `PAINEL`.

Rotas:

- `GET /api/ping` — verifica se está no ar
- `GET /api/state` / `POST /api/state` — estado do painel (JSON)
- `GET /api/photos` — lista de fotos
- `POST /api/photo-add` — envia uma foto (corpo = bytes da imagem, `Content-Type: image/...`, máx. 8 MB)
- `GET /api/photo/<id>` — devolve a foto
- `GET /api/weather?lat=&lon=&unit=` — repassa o Open-Meteo
- `GET /api/geocode?q=` — repassa a busca de cidades
- `GET /api/stream?u=<endereço>` — repassa o áudio da rádio (segue redirecionamentos, resolve `.m3u`/`.pls`)

Limites do plano gratuito da Cloudflare: 100 mil requisições/dia no Worker e 1 GB no KV (espaço de sobra para fotos e estado).

## Aviso de privacidade

O repositório e o painel são **públicos**: qualquer pessoa com o link vê o placar, a agenda, as configurações e as **fotos** enviadas. Não há senha. Não coloque dados sensíveis nem fotos íntimas.
Para trocar o que está no ar, basta editar os arquivos deste repositório — o GitHub Pages publica sozinho em cerca de 1 minuto.

## Limitações do iPad 2 / iOS 9

- O Safari do iOS 9 não permite ao site ler a galeria de fotos sozinho: use **+ Fotos do iPad** uma vez para escolher as fotos.
- O volume da rádio no iPad é controlado pelos botões físicos.
- O código é ES5 + CSS com prefixos `-webkit-` (sem `fetch`, `grid`, `gap`, variáveis CSS), testado em navegador moderno; não foi possível testar fisicamente em um iPad 2.
