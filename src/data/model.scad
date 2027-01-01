// Encaixe reto: cada divisória é uma placa retangular lisa, impressa deitada, e entra numa
// ranhura de paredes paralelas do conector.

module engraving(label, length) {
    size = max(2, min(8, panel_height * 0.16, length / (len(label) + 1)));
    // Duas camadas de 0,2 mm, desde que sobre espessura por baixo.
    depth = panel_thickness >= 1.2 ? 0.4 : 0.2;
    translate([length / 2, 2, panel_thickness - depth]) linear_extrude(depth + 1)
        text(label, size=size, halign="center", valign="bottom", font="Liberation Sans:style=Bold");
}

// Placa deitada, como se imprime: comprimento em x, altura em y, etiqueta na face de cima.
module flat_panel(length, label) {
    if (length > 0) difference() {
        cube([length, panel_height, panel_thickness]);
        engraving(label, length);
    }
}

// Placa de pé no seu lugar na gaveta.
module panel_model(row) {
    angle = atan2(row[3] - row[1], row[2] - row[0]);
    translate([row[0], row[1], 0]) rotate([0, 0, angle])
        translate([row[4], panel_thickness / 2, 0]) rotate([90, 0, 0]) flat_panel(row[5], row[6]);
}

// Braços da máscara: +x, -x, +y, -y.
arms = [[1, 0], [2, 180], [4, 90], [8, 270]];
function has_arm(mask, index) = floor(mask / arms[index][0]) % 2 == 1;

module body(node) {
    translate([node[0], node[1]]) {
        square(body_width, center = true);
        for (i = [0 : 3]) if (has_arm(node[2], i)) rotate(arms[i][1])
            translate([0, -body_width / 2]) square([slot_inset + node[3][i], body_width]);
    }
}

// Ranhura de uma divisória, alargada a 45° em baixo, em cima e na boca.
module seat(depth) {
    half = slot_width / 2;
    wide = half + slot_flare;
    h = panel_height;
    mouth = slot_inset + depth;
    // Um pouco menor que o de baixo: com arestas coincidentes ficariam fendas na malha.
    lead = 0.75 * slot_flare;
    multmatrix([[0, 0, 1, slot_inset], [1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 0, 1]]) linear_extrude(depth + 1)
        polygon([[-wide, -1], [wide, -1], [wide, 0], [half, slot_flare], [half, h - slot_flare], [wide, h], [wide, h + 1],
                 [-wide, h + 1], [-wide, h], [-half, h - slot_flare], [-half, slot_flare], [-wide, 0]]);
    translate([0, 0, -1]) linear_extrude(h + 2)
        polygon([[mouth - lead, -half], [mouth + 1, -half - lead - 1], [mouth + 1, half + lead + 1], [mouth - lead, half]]);
}

module seats(node, mask) {
    for (i = [0 : 3]) if (has_arm(mask, i) && node[3][i] > 0)
        translate([node[0], node[1], 0]) rotate(arms[i][1]) seat(node[3][i]);
}

module connector_model(node) {
    difference() {
        linear_extrude(panel_height) body(node);
        seats(node, node[2]);
    }
}

// Emenda reta de topo, como se imprime: um braço para cima e outro para baixo.
module upright_splice(depths) {
    horizontal = depths[0] > 0;
    a = horizontal ? depths[0] : depths[2];
    b = horizontal ? depths[1] : depths[3];
    translate([panel_height, body_width / 2, slot_inset + b]) rotate([0, -90, 0])
        connector_model([0, 0, 3, [a, b, 0, 0]]);
}

// Dois T próximos num só corpo; a divisória entre eles passa a travessa maciça.
module offset_model(row) {
    a = row[0];
    b = row[1];
    difference() {
        linear_extrude(panel_height) {
            body(a);
            body(b);
            hull() for (node = [a, b]) translate([node[0], node[1]]) square(body_width, center = true);
        }
        seats(a, row[2]);
        seats(b, row[3]);
    }
}

module scene(mode) {
    raised = mode == "exploded";
    flat = mode == "flat";
    if (len(panels)) for (i = [0 : len(panels) - 1]) {
        p = panels[i];
        color([0.94, 0.95, 0.93])
            if (flat) translate([0, i * (panel_height + 5), 0]) flat_panel(p[5], p[6]);
            else translate([0, 0, raised ? (i % 3) * 22 : 0]) panel_model(p);
    }
    if (len(connectors)) for (i = [0 : len(connectors) - 1]) {
        c = connectors[i];
        color([0.10, 0.35, 0.27])
            if (flat) connector_model([(i % 8) * 30, -40 - floor(i / 8) * 30, c[2], c[3]]);
            else translate([0, 0, raised ? (i % 3 + 1) * 22 : 0]) connector_model(c);
    }
    if (len(offsets)) for (i = [0 : len(offsets) - 1]) {
        a = offsets[i][0];
        color([0.10, 0.35, 0.27])
            translate(flat ? [(i % 6) * 45 - a[0], -90 - floor(i / 6) * 40 - a[1], 0] :
                [0, 0, raised ? (i % 3 + 1) * 22 : 0]) offset_model(offsets[i]);
    }
}

if (render_mode == "assembly" || render_mode == "exploded" || render_mode == "flat") scene(render_mode);
else if (render_mode == "panel" && len(panels)) panel_model(panels[max(0, min(panel_index, len(panels) - 1))]);
else if (render_mode == "connector" && len(connectors)) connector_model(connectors[max(0, min(connector_index, len(connectors) - 1))]);
else if (render_mode == "offset") {
    if (len(offsets)) offset_model(offsets[max(0, min(offset_index, len(offsets) - 1))]);
    else echo("O projeto não tem conectores compostos.");
}
