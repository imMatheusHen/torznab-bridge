# Torznab Bridge Runtime

Este diretório contém o runtime atual do Torznab Bridge.

## Modos de indexador

- `TORZNAB_SOURCES=stremio,betor`
- `TORZNAB_SOURCES=database`
- fallback legado: `TORZNAB_SOURCE`

## Variáveis principais

- `TORZNAB_BASE_URL`
- `TORZNAB_CONFIGURATION`
- `TORZNAB_STREMIO_URL`
- `TORZNAB_BETOR_URL` para um catálogo HTML legado personalizado
- `TORZNAB_BETOR_SEARCH_URL` para substituir a URL da API BeTor Search
- `TORZNAB_API_KEY`
- `TORZNAB_IPTV_ENABLED=0` para desabilitar o EmbedTV por padrão
- `TORZNAB_EMBEDTV_BASE_URL` para apontar a uma origem compatível em testes
- `TORZNAB_EMBEDTV_HLS_PROXY=1` para forçar o proxy de manifesto/segmentos HLS
- `TORZNAB_EMBEDTV_KEEPALIVE_TIMEOUT_MS` controla o tempo ocioso do pool upstream; padrão 30 s, limitado a 120 s
- `DATABASE_URI`

## Endpoints úteis

- `/api?t=caps`
- `/health`
- `/status`
- `/configure`
- `/iptv/embedtv/playlist.m3u`
- `/iptv/embedtv/epg.xml`
- `/iptv/embedtv/events`
- `/iptv/embedtv/status?probe=1`

## IPTV / EmbedTV

A seção `IPTV / EmbedTV` da configuração permite habilitar ou desabilitar o
módulo. Para usar em um player IPTV, informe a playlist
`http://IP_DO_SERVIDOR:9699/iptv/embedtv/playlist.m3u` e o EPG
`http://IP_DO_SERVIDOR:9699/iptv/embedtv/epg.xml`. O bridge resolve as páginas
dinâmicas e os manifestos HLS sem transcodificar vídeo. Ele usa acesso direto
quando a origem e o player aceitam os recursos; caso precise adaptar a extensão
para clientes FFmpeg, transmite os segmentos com backpressure, repassa respostas
`206`/`Content-Range` para pedidos `Range` e encerra a origem quando o player
cancela a reprodução.

## Busca de fontes

O BeTor usa a API pública do BeTor Search por padrão. A busca tenta IMDb,
TMDB e texto, com limite de páginas e cache de respostas. IDs ausentes podem
ser resolvidos pelo Cinemeta. Para consultas IMDb sem título, o Detour tenta
obter o título em português na página pública correspondente do TMDB.

O HDRTorrent consulta a busca e até três páginas de detalhes por consulta.
Resultados com IMDb diferente do solicitado são descartados. A seção de
provedores mostra a quantidade de requisições e o HTML recebido na última
consulta ao site.

O Comando consulta diretamente a busca e as páginas de detalhes de
`comando1.com`. Se a busca receber uma verificação de acesso, o resultado é
reportado como bloqueado. O Detour não consulta o índice do BeTor para substituir
resultados do Comando. A home pública pode continuar disponível durante esse bloqueio.

Consultas Torznab sem título nem IMDb usam a listagem recente da home dos
provedores Detour habilitados. A leitura é limitada às páginas de detalhes
configuradas, com três por padrão. Consultas de filme ou série filtram pelos
metadados da listagem e dos detalhes. A busca textual e os recentes mantêm
circuitos de bloqueio separados, pois a home pode continuar acessível.

O [BeTor Search](https://github.com/betorbr/betor-search) documenta os filtros
e o formato da API. O catálogo pode conter registros sem identificadores ou
metadados completos. Quando uma busca informa IMDb, registros sem identidade
compatível são descartados.

Para a metodologia reproduzível de investigação e resolução HLS do EmbedTV,
consulte [../../docs/EMBEDTV-STREAM-RESOLUTION.md](../../docs/EMBEDTV-STREAM-RESOLUTION.md).

## Semântica dos releases

- Para resultados Detour, o nome de release do magnet tem prioridade quando é
  coerente com a consulta; títulos promocionais da página ficam como dado de
  origem e não substituem a identidade do release.
- O provider é transmitido no atributo Torznab `provider`, separado do título.
  O atributo `files` só é emitido quando a origem fornece uma contagem conhecida;
  ausência não deve ser interpretada como um arquivo nem como cobertura de série.
