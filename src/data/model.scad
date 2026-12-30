scale_xy = panel_thickness / base_thickness;
profile_lift = max([for (p = tip_profile) abs(p[1])]) * scale_xy;

module wall(length, thickness, height) {
    translate([0, -thickness / 2, 0]) cube([length, thickness, height]);
}

module profile(points) {
    linear_extrude(panel_height) scale([scale_xy, scale_xy]) polygon(points);
}

// Folga por lado entre a ponta da divisória e a ranhura do conector.
fit = min(max(0, connector_clearance), 0.3 * panel_thickness);
// O pescoço tem de caber em duas linhas de um bico de 0,4 mm: mais fino, a fatiadora mete lá plástico
// a mais ou uma linha só. Aí a folga cede, até um mínimo de 0,15 mm por lado; a âncora mantém-na inteira.
neck = max(panel_thickness - 2 * fit, min(0.84, panel_thickness - 2 * min(fit, 0.15)));
// Comprimento da ponta que fica dentro do braço do conector (inclui margem).
fit_reach = (connector_arm - socket_inset) * scale_xy + 0.4;

// Ponta encaixada: âncora recuada `fit` em todo o contorno e pescoço até sair do braço.
module fitted_tip(reach) {
    neck_start = 0.75 * tip_depth * scale_xy;
    linear_extrude(panel_height) union() {
        offset(delta = -fit) union() {
            scale([scale_xy, scale_xy]) polygon(tip_profile);
            translate([tip_depth * scale_xy - 0.08, -panel_thickness / 2])
                square([reach + fit - tip_depth * scale_xy + 0.08, panel_thickness]);
        }
        translate([neck_start, -neck / 2]) square([reach - neck_start, neck]);
    }
}

function end_inset(connected) = connected ? socket_inset * scale_xy : 0;

module panel_shape(length, connected_start, connected_end) {
    begin = end_inset(connected_start);
    end = length - end_inset(connected_end);
    tip = tip_depth * scale_xy;
    reach = max(tip, min(fit_reach, (end - begin) / 2));
    fitted_start = connected_start && fit > 0;
    fitted_end = connected_end && fit > 0;
    first = begin + (fitted_start ? reach : tip) - 0.08;
    last = end - (fitted_end ? reach : tip) + 0.08;
    if (last > first) translate([first, 0, 0]) wall(last - first, panel_thickness, panel_height);
    if (fitted_start) translate([begin, 0, 0]) fitted_tip(reach);
    else translate([begin, 0, 0]) profile(tip_profile);
    if (fitted_end) translate([end, 0, 0]) rotate([0, 0, 180]) fitted_tip(reach);
    else translate([end, 0, 0]) rotate([0, 0, 180]) profile(tip_profile);
}

module engraving(label, x) {
    size = max(2, min(5, panel_height * 0.12));
    depth = min(0.30, 0.20 * panel_thickness);
    multmatrix([[1,0,0,x], [0,0,1,-panel_thickness/2-0.01], [0,1,0,2], [0,0,0,1]])
        linear_extrude(depth + 0.02)
            text(label, size=size, halign="center", valign="bottom", font="Liberation Sans:style=Bold");
}

module panel_model(row) {
    angle = atan2(row[3] - row[1], row[2] - row[0]);
    translate([row[0], row[1], 0]) rotate([0, 0, angle]) difference() {
        panel_shape(row[4], row[5], row[6]);
        if (row[4] > 2) engraving(row[7], row[4] / 2);
    }
}

// Janela de um segmento no plano XZ, extrudida através da espessura.
// `left` e `right` são listas [x em z=0, x a meia altura, x em z=altura].
// Fronteira do corte em x = corte + chevron(z): -reach a meia altura, +reach em baixo e em cima.
function chevron(cut, reach, shift) = [cut + reach + shift, cut - reach + shift, cut + reach + shift];

module piece_window(left, right) {
    mid = panel_height / 2;
    rotate([90, 0, 0]) linear_extrude(max(40, 4 * panel_thickness), center = true)
        polygon([[left[0], -1], [left[0], 0], [left[1], mid], [left[2], panel_height], [left[2], panel_height + 1],
                 [right[2], panel_height + 1], [right[2], panel_height], [right[1], mid], [right[0], 0], [right[0], -1]]);
}

module panel_piece(length, first_connected, last_connected, start, end, index, count, label) {
    if (count == 1) panel_model([0, 0, length, 0, length, first_connected, last_connected, label]);
    else {
        // Emenda em chevron na vista lateral: o segmento seguinte entra com uma língua em cunha
        // a meia altura e o anterior abraça-a por cima e por baixo. Todas as faces ficam a
        // pelo menos 45°, por isso a emenda imprime sem suportes e trava nos dois sentidos em Z.
        first = index == 0;
        last = index == count - 1;
        clearance = max(0.12, connector_clearance);
        reach = min(joint_length, panel_height / 4);
        difference() {
            intersection() {
                panel_shape(length, first_connected, last_connected);
                piece_window(first ? [-1, -1, -1] : chevron(start, reach, clearance / 2),
                             last ? [length + 1, length + 1, length + 1] : chevron(end, reach, -clearance / 2));
            }
            engraving(label, (start + end) / 2);
        }
    }
}

module connector_outline(row) {
    translate([row[0], row[1]]) rotate(row[3]) scale([scale_xy, scale_xy])
        polygon(row[2] == "L" ? l_profile : row[2] == "T" ? t_profile : row[2] == "E" ? e_profile : x_profile);
}

module connector_model(row) {
    linear_extrude(panel_height) connector_outline(row);
}

// Lugar de uma divisória no conector: âncora nominal e ranhura até à boca do braço.
module seat() {
    inset = socket_inset * scale_xy;
    translate([inset, 0]) {
        scale([scale_xy, scale_xy]) polygon(tip_profile);
        translate([tip_depth * scale_xy - 0.08, -panel_thickness / 2])
            square([connector_arm * scale_xy + 1 - inset - tip_depth * scale_xy, panel_thickness]);
    }
}

// Bits da máscara: 1 = +x, 2 = -x, 4 = +y, 8 = -y.
module seats(node, mask) {
    for (arm = [[1, 0], [2, 180], [4, 90], [8, 270]])
        if (floor(mask / arm[0]) % 2 == 1) translate([node[0], node[1]]) rotate(arm[1]) seat();
}

module offset_model(row) {
    a = row[0];
    b = row[1];
    dx = b[0] - a[0];
    dy = b[1] - a[1];
    // Com os dois T próximos, o corpo de um invade as cavidades do outro: reabrem-se os lugares.
    // A travessa excede a ranhura em 0,05 mm por lado: com arestas coincidentes ficariam fendas.
    bridge = panel_thickness + 0.1;
    linear_extrude(panel_height) difference() {
        union() {
            connector_outline(a);
            connector_outline(b);
            translate([a[0], a[1]]) rotate(atan2(dy, dx)) translate([0, -bridge / 2])
                square([norm([dx, dy]), bridge]);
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
            if (flat) panel_model([0, i * 12, p[4], i * 12, p[4], p[5], p[6], p[7]]);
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
