# soundstage: Mesa de Som

Extensão de soundboard para o [Owlbear Rodeo](https://www.owlbear.rodeo) 2.0.

## Instalar

No seu perfil do Owlbear Rodeo, adicione a extensão com este link e ative-a na sala:

    https://juvanjosedev.github.io/soundstage/manifest.json

## O que faz

- O mestre importa arquivos de áudio (até 30 MB cada), links de áudio `https` ou links do YouTube.
- **Importar backup** lê o backup `.json` do OwlSound, com as pastas, e as cópias da Mesa de Som.
- Sons do YouTube tocam pelo player do próprio YouTube em cada navegador: podem ter anúncios, e
  alguns vídeos não permitem ser tocados fora do site.
- Vários sons tocam ao mesmo tempo, com pausar, parar, repetir, volume e **Trocar por…**.
  Tudo vale para a sala inteira; cada pessoa ajusta o próprio volume.
- Busca por nome, sem diferenciar acentos.
- Trocar, pausar, continuar e parar fazem uma transição suave (fade de 2,5 s). Um som disparado
  no pad entra no volume cheio.
- O som continua com o painel fechado.
- **Salvar cópia** guarda a biblioteca inteira em um arquivo; **Importar backup** a traz de volta.

## Bom saber

- A biblioteca fica no navegador do mestre, não neste repositório. Em outro endereço,
  navegador ou computador ela começa vazia.
- Os arquivos vão direto do mestre para cada jogador (WebRTC). Em redes muito restritas essa
  ligação pode falhar; nesse caso, use sons por link.
- Se o navegador bloquear o áudio, um aviso pede um clique na sala.

## Desenvolver

    npm install
    npm run dev

Abra `http://localhost:5173/demo.html` para simular mestre e jogador. Cada envio para a
branch `main` publica o site pelo GitHub Actions.
