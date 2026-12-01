<img src="assets/icon.svg" width="64" height="64" alt="">

# Divisor de Gavetas

O Modular é um editor paramétrico de divisórias para gavetas. Edite a topologia em 2D, inspecione as peças em 3D e exporte o documento em JSON, a geometria em OpenSCAD ou um projeto 3MF com as peças distribuídas pelas placas de impressão.

## Executar

Requer Node.js 22.18 ou posterior.

```sh
npm ci
npm run dev
```

Para experimentar a PWA, execute `npm run build` e `npm run preview`. O build estático fica em `dist/`. O navegador pode instalar a aplicação a partir de localhost ou de um servidor HTTPS.

A edição 2D, os cálculos de impressão e a exportação de texto funcionam offline após a primeira abertura da PWA. O refinamento 3D e a geração de malhas 3MF precisam de descarregar o motor OpenSCAD na primeira utilização.

O documento é guardado no fragmento do endereço. Para transportar o layout, use **Copiar link** ou descarregue o **JSON**. O **HTML portátil** abre diretamente no navegador e aceita o mesmo fragmento de estado.

## Verificar

`npm test` compara a normalização, os identificadores, a geometria e o empacotamento dos 12 casos da versão de referência. `npm run typecheck` verifica os tipos. A aplicação usa SolidJS 2 e o renderer `@solidjs/web` com o [plugin oficial para Vite](https://docs.solidjs.com/getting-started/manual-setup).
