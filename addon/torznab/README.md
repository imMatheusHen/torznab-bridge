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

O Comando usa acesso direto enquanto estiver disponível. Se o site responder
com uma verificação de acesso, o bridge aguarda antes de tentar novamente e
consulta os registros do Comando no índice público do BeTor. A interface
identifica esse modo como “Via BeTor”. A cobertura depende do que estiver
indexado e pode ser menor que a do site. O bridge não contorna verificações
de acesso.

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
