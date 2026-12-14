BEGIN;

CREATE TABLE public.felynx_municipios (
  codigo smallint PRIMARY KEY,
  codigo_departamento smallint NOT NULL,
  departamento text NOT NULL,
  municipio text NOT NULL,
  UNIQUE (departamento, municipio)
);
ALTER TABLE public.felynx_municipios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.felynx_municipios FROM PUBLIC, anon, authenticated;

-- Códigos cotejados con el catálogo de municipios de la boleta ENEIC del INE.
INSERT INTO public.felynx_municipios (codigo, codigo_departamento, departamento, municipio)
VALUES
  (101, 1, 'Guatemala', 'Guatemala'),
  (102, 1, 'Guatemala', 'Santa Catarina Pinula'),
  (103, 1, 'Guatemala', 'San José Pinula'),
  (104, 1, 'Guatemala', 'San José Del Golfo'),
  (105, 1, 'Guatemala', 'Palencia'),
  (106, 1, 'Guatemala', 'Chinautla'),
  (107, 1, 'Guatemala', 'San Pedro Ayampuc'),
  (108, 1, 'Guatemala', 'Mixco'),
  (109, 1, 'Guatemala', 'San Pedro Sacatepéquez'),
  (110, 1, 'Guatemala', 'San Juan Sacatepéquez'),
  (111, 1, 'Guatemala', 'San Raymundo'),
  (112, 1, 'Guatemala', 'Chuarrancho'),
  (113, 1, 'Guatemala', 'Fraijanes'),
  (114, 1, 'Guatemala', 'Amatitlán'),
  (115, 1, 'Guatemala', 'Villa Nueva'),
  (116, 1, 'Guatemala', 'Villa Canales'),
  (117, 1, 'Guatemala', 'Petapa'),
  (201, 2, 'El Progreso', 'Guastatoya'),
  (202, 2, 'El Progreso', 'Morazán'),
  (203, 2, 'El Progreso', 'San Agustín Acasaguastlán'),
  (204, 2, 'El Progreso', 'San Cristóbal Acasaguastlán'),
  (205, 2, 'El Progreso', 'El Jícaro'),
  (206, 2, 'El Progreso', 'Sansare'),
  (207, 2, 'El Progreso', 'Sanarate'),
  (208, 2, 'El Progreso', 'San Antonio La Paz'),
  (301, 3, 'Sacatepéquez', 'Antigua Guatemala'),
  (302, 3, 'Sacatepéquez', 'Jocotenango'),
  (303, 3, 'Sacatepéquez', 'Pastores'),
  (304, 3, 'Sacatepéquez', 'Sumpango'),
  (305, 3, 'Sacatepéquez', 'Santo Domingo Xenacoj'),
  (306, 3, 'Sacatepéquez', 'Santiago Sacatepéquez'),
  (307, 3, 'Sacatepéquez', 'San Bartolomé Milpas Altas'),
  (308, 3, 'Sacatepéquez', 'San Lucas Sacatepéquez'),
  (309, 3, 'Sacatepéquez', 'Santa Lucía Milpas Altas'),
  (310, 3, 'Sacatepéquez', 'Magdalena Milpas Altas'),
  (311, 3, 'Sacatepéquez', 'Santa María De Jesús'),
  (312, 3, 'Sacatepéquez', 'Ciudad Vieja'),
  (313, 3, 'Sacatepéquez', 'San Miguel Dueñas'),
  (314, 3, 'Sacatepéquez', 'Alotenango'),
  (315, 3, 'Sacatepéquez', 'San Antonio Aguas Calientes'),
  (316, 3, 'Sacatepéquez', 'Santa Catarina Barahona'),
  (401, 4, 'Chimaltenango', 'Chimaltenango'),
  (402, 4, 'Chimaltenango', 'San José Poaquil'),
  (403, 4, 'Chimaltenango', 'San Martín Jilotepeque'),
  (404, 4, 'Chimaltenango', 'Comalapa'),
  (405, 4, 'Chimaltenango', 'Santa Apolonia'),
  (406, 4, 'Chimaltenango', 'Tecpán Guatemala'),
  (407, 4, 'Chimaltenango', 'Patzún'),
  (408, 4, 'Chimaltenango', 'Pochuta'),
  (409, 4, 'Chimaltenango', 'Patzicía'),
  (410, 4, 'Chimaltenango', 'Santa Cruz Balanyá'),
  (411, 4, 'Chimaltenango', 'Acatenango'),
  (412, 4, 'Chimaltenango', 'Yepocapa'),
  (413, 4, 'Chimaltenango', 'San Andrés Itzapa'),
  (414, 4, 'Chimaltenango', 'Parramos'),
  (415, 4, 'Chimaltenango', 'Zaragoza'),
  (416, 4, 'Chimaltenango', 'El Tejar'),
  (501, 5, 'Escuintla', 'Escuintla'),
  (502, 5, 'Escuintla', 'Santa Lucía Cotzumalguapa'),
  (503, 5, 'Escuintla', 'La Democracia'),
  (504, 5, 'Escuintla', 'Siquinalá'),
  (505, 5, 'Escuintla', 'Masagua'),
  (506, 5, 'Escuintla', 'Tiquisate'),
  (507, 5, 'Escuintla', 'La Gomera'),
  (508, 5, 'Escuintla', 'Guanagazapa'),
  (509, 5, 'Escuintla', 'San José'),
  (510, 5, 'Escuintla', 'Iztapa'),
  (511, 5, 'Escuintla', 'Palín'),
  (512, 5, 'Escuintla', 'San Vicente Pacaya'),
  (513, 5, 'Escuintla', 'Nueva Concepción'),
  (514, 5, 'Escuintla', 'Sipacate'),
  (601, 6, 'Santa Rosa', 'Cuilapa'),
  (602, 6, 'Santa Rosa', 'Barberena'),
  (603, 6, 'Santa Rosa', 'Santa Rosa De Lima'),
  (604, 6, 'Santa Rosa', 'Casillas'),
  (605, 6, 'Santa Rosa', 'San Rafael Las Flores'),
  (606, 6, 'Santa Rosa', 'Oratorio'),
  (607, 6, 'Santa Rosa', 'San Juan Tecuaco'),
  (608, 6, 'Santa Rosa', 'Chiquimulilla'),
  (609, 6, 'Santa Rosa', 'Taxisco'),
  (610, 6, 'Santa Rosa', 'Santa María Ixhuatán'),
  (611, 6, 'Santa Rosa', 'Guazacapán'),
  (612, 6, 'Santa Rosa', 'Santa Cruz Naranjo'),
  (613, 6, 'Santa Rosa', 'Pueblo Nuevo Viñas'),
  (614, 6, 'Santa Rosa', 'Nueva Santa Rosa'),
  (701, 7, 'Sololá', 'Sololá'),
  (702, 7, 'Sololá', 'San José Chacayá'),
  (703, 7, 'Sololá', 'Santa María Visitación'),
  (704, 7, 'Sololá', 'Santa Lucía Utatlán'),
  (705, 7, 'Sololá', 'Nahualá'),
  (706, 7, 'Sololá', 'Santa Catarina Ixtahuacán'),
  (707, 7, 'Sololá', 'Santa Clara La Laguna'),
  (708, 7, 'Sololá', 'Concepción'),
  (709, 7, 'Sololá', 'San Andrés Semetabaj'),
  (710, 7, 'Sololá', 'Panajachel'),
  (711, 7, 'Sololá', 'Santa Catarina Palopó'),
  (712, 7, 'Sololá', 'San Antonio Palopó'),
  (713, 7, 'Sololá', 'San Lucas Tolimán'),
  (714, 7, 'Sololá', 'Santa Cruz La Laguna'),
  (715, 7, 'Sololá', 'San Pablo La Laguna'),
  (716, 7, 'Sololá', 'San Marcos La Laguna'),
  (717, 7, 'Sololá', 'San Juan La Laguna'),
  (718, 7, 'Sololá', 'San Pedro La Laguna'),
  (719, 7, 'Sololá', 'Santiago Atitlán'),
  (801, 8, 'Totonicapán', 'Totonicapán'),
  (802, 8, 'Totonicapán', 'San Cristóbal Totonicapán'),
  (803, 8, 'Totonicapán', 'San Francisco El Alto'),
  (804, 8, 'Totonicapán', 'San Andrés Xecul'),
  (805, 8, 'Totonicapán', 'Momostenango'),
  (806, 8, 'Totonicapán', 'Santa María Chiquimula'),
  (807, 8, 'Totonicapán', 'Santa Lucía La Reforma'),
  (808, 8, 'Totonicapán', 'San Bartolo'),
  (901, 9, 'Quetzaltenango', 'Quetzaltenango'),
  (902, 9, 'Quetzaltenango', 'Salcajá'),
  (903, 9, 'Quetzaltenango', 'Olintepeque'),
  (904, 9, 'Quetzaltenango', 'San Carlos Sija'),
  (905, 9, 'Quetzaltenango', 'Sibilia'),
  (906, 9, 'Quetzaltenango', 'Cabricán'),
  (907, 9, 'Quetzaltenango', 'Cajolá'),
  (908, 9, 'Quetzaltenango', 'San Miguel Sigüilá'),
  (909, 9, 'Quetzaltenango', 'San Juan Ostuncalco'),
  (910, 9, 'Quetzaltenango', 'San Mateo'),
  (911, 9, 'Quetzaltenango', 'Concepción Chiquirichapa'),
  (912, 9, 'Quetzaltenango', 'San Martín Sacatepéquez'),
  (913, 9, 'Quetzaltenango', 'Almolonga'),
  (914, 9, 'Quetzaltenango', 'Cantel'),
  (915, 9, 'Quetzaltenango', 'Huitán'),
  (916, 9, 'Quetzaltenango', 'Zunil'),
  (917, 9, 'Quetzaltenango', 'Colomba'),
  (918, 9, 'Quetzaltenango', 'San Francisco La Unión'),
  (919, 9, 'Quetzaltenango', 'El Palmar'),
  (920, 9, 'Quetzaltenango', 'Coatepeque'),
  (921, 9, 'Quetzaltenango', 'Génova'),
  (922, 9, 'Quetzaltenango', 'Flores Costa Cuca'),
  (923, 9, 'Quetzaltenango', 'La Esperanza'),
  (924, 9, 'Quetzaltenango', 'Palestina De los Altos'),
  (1001, 10, 'Suchitepéquez', 'Mazatenango'),
  (1002, 10, 'Suchitepéquez', 'Cuyotenango'),
  (1003, 10, 'Suchitepéquez', 'San Francisco Zapotitlán'),
  (1004, 10, 'Suchitepéquez', 'San Bernardino'),
  (1005, 10, 'Suchitepéquez', 'San José El Ídolo'),
  (1006, 10, 'Suchitepéquez', 'Santo Domingo Suchitepéquez'),
  (1007, 10, 'Suchitepéquez', 'San Lorenzo'),
  (1008, 10, 'Suchitepéquez', 'Samayac'),
  (1009, 10, 'Suchitepéquez', 'San Pablo Jocopilas'),
  (1010, 10, 'Suchitepéquez', 'San Antonio Suchitepéquez'),
  (1011, 10, 'Suchitepéquez', 'San Miguel Panán'),
  (1012, 10, 'Suchitepéquez', 'San Gabriel'),
  (1013, 10, 'Suchitepéquez', 'Chicacao'),
  (1014, 10, 'Suchitepéquez', 'Patulul'),
  (1015, 10, 'Suchitepéquez', 'Santa Bárbara'),
  (1016, 10, 'Suchitepéquez', 'San Juan Bautista'),
  (1017, 10, 'Suchitepéquez', 'Santo Tomás La Unión'),
  (1018, 10, 'Suchitepéquez', 'Zunilito'),
  (1019, 10, 'Suchitepéquez', 'Pueblo Nuevo'),
  (1020, 10, 'Suchitepéquez', 'Río Bravo'),
  (1021, 10, 'Suchitepéquez', 'San José La Máquina'),
  (1101, 11, 'Retalhuleu', 'Retalhuleu'),
  (1102, 11, 'Retalhuleu', 'San Sebastián'),
  (1103, 11, 'Retalhuleu', 'Santa Cruz Muluá'),
  (1104, 11, 'Retalhuleu', 'San Martín Zapotitlán'),
  (1105, 11, 'Retalhuleu', 'San Felipe'),
  (1106, 11, 'Retalhuleu', 'San Andrés Villa Seca'),
  (1107, 11, 'Retalhuleu', 'Champerico'),
  (1108, 11, 'Retalhuleu', 'Nuevo San Carlos'),
  (1109, 11, 'Retalhuleu', 'El Asintal'),
  (1201, 12, 'San Marcos', 'San Marcos'),
  (1202, 12, 'San Marcos', 'San Pedro Sacatepéquez'),
  (1203, 12, 'San Marcos', 'San Antonio Sacatepéquez'),
  (1204, 12, 'San Marcos', 'Comitancillo'),
  (1205, 12, 'San Marcos', 'San Miguel Ixtahuacán'),
  (1206, 12, 'San Marcos', 'Concepción Tutuapa'),
  (1207, 12, 'San Marcos', 'Tacaná'),
  (1208, 12, 'San Marcos', 'Sibinal'),
  (1209, 12, 'San Marcos', 'Tajumulco'),
  (1210, 12, 'San Marcos', 'Tejutla'),
  (1211, 12, 'San Marcos', 'San Rafael Pie De La Cuesta'),
  (1212, 12, 'San Marcos', 'Nuevo Progreso'),
  (1213, 12, 'San Marcos', 'El Tumbador'),
  (1214, 12, 'San Marcos', 'El Rodeo'),
  (1215, 12, 'San Marcos', 'Malacatán'),
  (1216, 12, 'San Marcos', 'Catarina'),
  (1217, 12, 'San Marcos', 'Ayutla'),
  (1218, 12, 'San Marcos', 'Ocós'),
  (1219, 12, 'San Marcos', 'San Pablo'),
  (1220, 12, 'San Marcos', 'El Quetzal'),
  (1221, 12, 'San Marcos', 'La Reforma'),
  (1222, 12, 'San Marcos', 'Pajapita'),
  (1223, 12, 'San Marcos', 'Ixchiguán'),
  (1224, 12, 'San Marcos', 'San José Ojetenam'),
  (1225, 12, 'San Marcos', 'San Cristóbal Cucho'),
  (1226, 12, 'San Marcos', 'Sipacapa'),
  (1227, 12, 'San Marcos', 'Esquipulas Palo Gordo'),
  (1228, 12, 'San Marcos', 'Río Blanco'),
  (1229, 12, 'San Marcos', 'San Lorenzo'),
  (1230, 12, 'San Marcos', 'La Blanca'),
  (1301, 13, 'Huehuetenango', 'Huehuetenango'),
  (1302, 13, 'Huehuetenango', 'Chiantla'),
  (1303, 13, 'Huehuetenango', 'Malacatancito'),
  (1304, 13, 'Huehuetenango', 'Cuilco'),
  (1305, 13, 'Huehuetenango', 'Nentón'),
  (1306, 13, 'Huehuetenango', 'San Pedro Necta'),
  (1307, 13, 'Huehuetenango', 'Jacaltenango'),
  (1308, 13, 'Huehuetenango', 'Soloma'),
  (1309, 13, 'Huehuetenango', 'San Ildefonso Ixtahuacán'),
  (1310, 13, 'Huehuetenango', 'Santa Bárbara'),
  (1311, 13, 'Huehuetenango', 'La Libertad'),
  (1312, 13, 'Huehuetenango', 'La Democracia'),
  (1313, 13, 'Huehuetenango', 'San Miguel Acatán'),
  (1314, 13, 'Huehuetenango', 'San Rafael La Independencia'),
  (1315, 13, 'Huehuetenango', 'Todos Santos Cuchumatán'),
  (1316, 13, 'Huehuetenango', 'San Juan Atitán'),
  (1317, 13, 'Huehuetenango', 'Santa Eulalia'),
  (1318, 13, 'Huehuetenango', 'San Mateo Ixtatán'),
  (1319, 13, 'Huehuetenango', 'Colotenango'),
  (1320, 13, 'Huehuetenango', 'San Sebastián Huehuetenango'),
  (1321, 13, 'Huehuetenango', 'Tectitán'),
  (1322, 13, 'Huehuetenango', 'Concepción Huista'),
  (1323, 13, 'Huehuetenango', 'San Juan Ixcoy'),
  (1324, 13, 'Huehuetenango', 'San Antonio Huista'),
  (1325, 13, 'Huehuetenango', 'San Sebastián Coatán'),
  (1326, 13, 'Huehuetenango', 'Barillas'),
  (1327, 13, 'Huehuetenango', 'Aguacatán'),
  (1328, 13, 'Huehuetenango', 'San Rafael Pétzal'),
  (1329, 13, 'Huehuetenango', 'San Gaspar Ixchil'),
  (1330, 13, 'Huehuetenango', 'Santiago Chimaltenango'),
  (1331, 13, 'Huehuetenango', 'Santa Ana Huista'),
  (1332, 13, 'Huehuetenango', 'Unión Cantinil'),
  (1333, 13, 'Huehuetenango', 'Petatán'),
  (1401, 14, 'Quiché', 'Santa Cruz Del Quiché'),
  (1402, 14, 'Quiché', 'Chiché'),
  (1403, 14, 'Quiché', 'Chinique'),
  (1404, 14, 'Quiché', 'Zacualpa'),
  (1405, 14, 'Quiché', 'Chajul'),
  (1406, 14, 'Quiché', 'Chichicastenango'),
  (1407, 14, 'Quiché', 'Patzité'),
  (1408, 14, 'Quiché', 'San Antonio Ilotenango'),
  (1409, 14, 'Quiché', 'San Pedro Jocopilas'),
  (1410, 14, 'Quiché', 'Cunén'),
  (1411, 14, 'Quiché', 'San Juan Cotzal'),
  (1412, 14, 'Quiché', 'Joyabaj'),
  (1413, 14, 'Quiché', 'Nebaj'),
  (1414, 14, 'Quiché', 'San Andrés Sajcabajá'),
  (1415, 14, 'Quiché', 'Uspantán'),
  (1416, 14, 'Quiché', 'Sacapulas'),
  (1417, 14, 'Quiché', 'San Bartolomé Jocotenango'),
  (1418, 14, 'Quiché', 'Canillá'),
  (1419, 14, 'Quiché', 'Chicamán'),
  (1420, 14, 'Quiché', 'Ixcán'),
  (1421, 14, 'Quiché', 'Pachalum'),
  (1501, 15, 'Baja Verapaz', 'Salamá'),
  (1502, 15, 'Baja Verapaz', 'San Miguel Chicaj'),
  (1503, 15, 'Baja Verapaz', 'Rabinal'),
  (1504, 15, 'Baja Verapaz', 'Cubulco'),
  (1505, 15, 'Baja Verapaz', 'Granados'),
  (1506, 15, 'Baja Verapaz', 'El Chol'),
  (1507, 15, 'Baja Verapaz', 'San Jerónimo'),
  (1508, 15, 'Baja Verapaz', 'Purulhá'),
  (1601, 16, 'Alta Verapaz', 'Cobán'),
  (1602, 16, 'Alta Verapaz', 'Santa Cruz Verapaz'),
  (1603, 16, 'Alta Verapaz', 'San Cristóbal Verapaz'),
  (1604, 16, 'Alta Verapaz', 'Tactic'),
  (1605, 16, 'Alta Verapaz', 'Tamahú'),
  (1606, 16, 'Alta Verapaz', 'Tucurú'),
  (1607, 16, 'Alta Verapaz', 'Panzós'),
  (1608, 16, 'Alta Verapaz', 'Senahú'),
  (1609, 16, 'Alta Verapaz', 'San Pedro Carchá'),
  (1610, 16, 'Alta Verapaz', 'San Juan Chamelco'),
  (1611, 16, 'Alta Verapaz', 'Lanquín'),
  (1612, 16, 'Alta Verapaz', 'Cahabón'),
  (1613, 16, 'Alta Verapaz', 'Chisec'),
  (1614, 16, 'Alta Verapaz', 'Chahal'),
  (1615, 16, 'Alta Verapaz', 'Fray Bartolomé De Las Casas'),
  (1616, 16, 'Alta Verapaz', 'Santa Catalina La Tinta'),
  (1617, 16, 'Alta Verapaz', 'Raxruhá'),
  (1701, 17, 'Petén', 'Flores'),
  (1702, 17, 'Petén', 'San José'),
  (1703, 17, 'Petén', 'San Benito'),
  (1704, 17, 'Petén', 'San Andrés'),
  (1705, 17, 'Petén', 'La Libertad'),
  (1706, 17, 'Petén', 'San Francisco'),
  (1707, 17, 'Petén', 'Santa Ana'),
  (1708, 17, 'Petén', 'Dolores'),
  (1709, 17, 'Petén', 'San Luis'),
  (1710, 17, 'Petén', 'Sayaxché'),
  (1711, 17, 'Petén', 'Melchor de Mencos'),
  (1712, 17, 'Petén', 'Poptún'),
  (1713, 17, 'Petén', 'Las Cruces'),
  (1714, 17, 'Petén', 'El Chal'),
  (1801, 18, 'Izabal', 'Puerto Barrios'),
  (1802, 18, 'Izabal', 'Livingston'),
  (1803, 18, 'Izabal', 'El Estor'),
  (1804, 18, 'Izabal', 'Morales'),
  (1805, 18, 'Izabal', 'Los Amates'),
  (1901, 19, 'Zacapa', 'Zacapa'),
  (1902, 19, 'Zacapa', 'Estanzuela'),
  (1903, 19, 'Zacapa', 'Río Hondo'),
  (1904, 19, 'Zacapa', 'Gualán'),
  (1905, 19, 'Zacapa', 'Teculután'),
  (1906, 19, 'Zacapa', 'Usumatlán'),
  (1907, 19, 'Zacapa', 'Cabañas'),
  (1908, 19, 'Zacapa', 'San Diego'),
  (1909, 19, 'Zacapa', 'La Unión'),
  (1910, 19, 'Zacapa', 'Huité'),
  (1911, 19, 'Zacapa', 'San Jorge'),
  (2001, 20, 'Chiquimula', 'Chiquimula'),
  (2002, 20, 'Chiquimula', 'San José La Arada'),
  (2003, 20, 'Chiquimula', 'San Juan Ermita'),
  (2004, 20, 'Chiquimula', 'Jocotán'),
  (2005, 20, 'Chiquimula', 'Camotán'),
  (2006, 20, 'Chiquimula', 'Olopa'),
  (2007, 20, 'Chiquimula', 'Esquipulas'),
  (2008, 20, 'Chiquimula', 'Concepción Las Minas'),
  (2009, 20, 'Chiquimula', 'Quezaltepeque'),
  (2010, 20, 'Chiquimula', 'San Jacinto'),
  (2011, 20, 'Chiquimula', 'Ipala'),
  (2101, 21, 'Jalapa', 'Jalapa'),
  (2102, 21, 'Jalapa', 'San Pedro Pinula'),
  (2103, 21, 'Jalapa', 'San Luis Jilotepeque'),
  (2104, 21, 'Jalapa', 'San Manuel Chaparrón'),
  (2105, 21, 'Jalapa', 'San Carlos Alzatate'),
  (2106, 21, 'Jalapa', 'Monjas'),
  (2107, 21, 'Jalapa', 'Mataquescuintla'),
  (2201, 22, 'Jutiapa', 'Jutiapa'),
  (2202, 22, 'Jutiapa', 'El Progreso'),
  (2203, 22, 'Jutiapa', 'Santa Catarina Mita'),
  (2204, 22, 'Jutiapa', 'Agua Blanca'),
  (2205, 22, 'Jutiapa', 'Asunción Mita'),
  (2206, 22, 'Jutiapa', 'Yupiltepeque'),
  (2207, 22, 'Jutiapa', 'Atescatempa'),
  (2208, 22, 'Jutiapa', 'Jerez'),
  (2209, 22, 'Jutiapa', 'El Adelanto'),
  (2210, 22, 'Jutiapa', 'Zapotitlán'),
  (2211, 22, 'Jutiapa', 'Comapa'),
  (2212, 22, 'Jutiapa', 'Jalpatagua'),
  (2213, 22, 'Jutiapa', 'Conguaco'),
  (2214, 22, 'Jutiapa', 'Moyuta'),
  (2215, 22, 'Jutiapa', 'Pasaco'),
  (2216, 22, 'Jutiapa', 'San José Acatempa'),
  (2217, 22, 'Jutiapa', 'Quesada');

ALTER TABLE public.felynx_pedidos ADD COLUMN whatsapp_consentido boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.felynx_validar_contacto_entrega()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- Los pedidos anteriores conservan sus datos al cambiar su estado o comprobante.
  IF TG_OP = 'UPDATE' AND
     (NEW.telefono, NEW.envio, NEW.departamento, NEW.municipio) IS NOT DISTINCT FROM
     (OLD.telefono, OLD.envio, OLD.departamento, OLD.municipio) THEN
    RETURN NEW;
  END IF;
  IF NEW.telefono IS NULL OR NEW.telefono !~ '^[0-9]{8}$' THEN
    RAISE EXCEPTION 'El teléfono debe tener exactamente ocho dígitos.';
  END IF;
  IF NEW.envio = 'cargo_expreso' AND NOT EXISTS (
    SELECT 1 FROM public.felynx_municipios
    WHERE departamento = NEW.departamento AND municipio = NEW.municipio
  ) THEN
    RAISE EXCEPTION 'Selecciona un municipio del departamento indicado.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.felynx_validar_contacto_entrega() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER felynx_validar_contacto_entrega
BEFORE INSERT OR UPDATE OF telefono, envio, departamento, municipio ON public.felynx_pedidos
FOR EACH ROW EXECUTE FUNCTION public.felynx_validar_contacto_entrega();

CREATE FUNCTION public.felynx_crear_pedido_web(
  p_operacion uuid, p_nombre text, p_telefono text, p_envio text,
  p_departamento text, p_municipio text, p_direccion text, p_referencias text,
  p_metodo text, p_items jsonb, p_whatsapp_consentido boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE resultado jsonb;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('felynx-web:' || p_operacion::text, 0));
  resultado := public.felynx_crear_pedido(
    p_operacion, p_nombre, p_telefono, p_envio, p_departamento, p_municipio,
    p_direccion, p_referencias, p_metodo, p_items
  );
  IF p_whatsapp_consentido AND (resultado->>'repetido')::boolean IS FALSE THEN
    UPDATE public.felynx_pedidos SET whatsapp_consentido = true WHERE operacion = p_operacion;
  END IF;
  RETURN resultado;
END $$;
REVOKE ALL ON FUNCTION public.felynx_crear_pedido_web(uuid,text,text,text,text,text,text,text,text,jsonb,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.felynx_crear_pedido_web(uuid,text,text,text,text,text,text,text,text,jsonb,boolean) TO anon, authenticated;

-- Almacenamiento privado: el cliente puede escribir una sola vez en la ruta de su pedido.
UPDATE storage.buckets SET public = false, file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp']
WHERE id = 'felynx-comprobantes';
DROP POLICY IF EXISTS felynx_comprobante_reemplazar ON storage.objects;
ALTER POLICY felynx_restringir_actualizacion_comprobantes ON storage.objects
  USING (bucket_id <> 'felynx-comprobantes')
  WITH CHECK (bucket_id <> 'felynx-comprobantes');

CREATE FUNCTION public.felynx_objeto_comprobante_valido(p_ruta text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM storage.objects AS objeto
    WHERE objeto.bucket_id = 'felynx-comprobantes' AND objeto.name = p_ruta
      AND lower(objeto.metadata->>'mimetype') IN ('image/jpeg','image/png','image/webp')
      AND CASE WHEN objeto.metadata->>'size' ~ '^[0-9]{1,8}$'
        THEN (objeto.metadata->>'size')::integer BETWEEN 1 AND 5242880 ELSE false END
  )
$$;
REVOKE ALL ON FUNCTION public.felynx_objeto_comprobante_valido(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.felynx_adjuntar_comprobante(p_pedido uuid, p_token text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE pedido public.felynx_pedidos%rowtype; ruta text;
BEGIN
  SELECT * INTO pedido FROM public.felynx_pedidos WHERE id = p_pedido FOR UPDATE;
  IF NOT FOUND OR pedido.token_comprobante IS DISTINCT FROM p_token OR pedido.metodo_pago <> 'deposito' THEN
    RAISE EXCEPTION 'No se pudo validar el pedido para adjuntar el comprobante.';
  END IF;
  ruta := p_pedido::text || '/' || p_token;
  IF pedido.comprobante_path = ruta THEN
    RETURN public.felynx_objeto_comprobante_valido(ruta);
  END IF;
  IF pedido.estado <> 'Pendiente de pago' OR pedido.reserva_hasta <= now() THEN
    RAISE EXCEPTION 'La reserva ya no está vigente.';
  END IF;
  IF NOT public.felynx_objeto_comprobante_valido(ruta) THEN RETURN false; END IF;
  UPDATE public.felynx_pedidos SET comprobante_path = ruta, actualizado_en = now() WHERE id = p_pedido;
  RETURN true;
END $$;

-- Recupera imágenes que sí llegaron al bucket y quedaron sin asociar al pedido.
UPDATE public.felynx_pedidos AS pedido
SET comprobante_path = pedido.id::text || '/' || pedido.token_comprobante
WHERE pedido.metodo_pago = 'deposito' AND pedido.comprobante_path IS NULL
  AND public.felynx_objeto_comprobante_valido(pedido.id::text || '/' || pedido.token_comprobante);

CREATE TABLE public.felynx_whatsapp_guias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id uuid NOT NULL REFERENCES public.felynx_pedidos(id),
  guia text NOT NULL,
  guia_clave text GENERATED ALWAYS AS (upper(btrim(guia))) STORED,
  estado text NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente','procesando','aceptado','rechazado','incierto','omitido')),
  creado_en timestamptz NOT NULL DEFAULT now(),
  tomado_en timestamptz,
  proveedor_id text,
  resultado text,
  UNIQUE (pedido_id, guia_clave)
);
ALTER TABLE public.felynx_whatsapp_guias ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.felynx_whatsapp_guias FROM PUBLIC, anon, authenticated, service_role;
CREATE INDEX felynx_whatsapp_por_estado ON public.felynx_whatsapp_guias(estado, creado_en);

CREATE FUNCTION public.felynx_encolar_guia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.whatsapp_consentido AND NEW.estado <> 'Cancelado' AND NEW.telefono ~ '^[0-9]{8}$'
     AND nullif(btrim(NEW.guia), '') IS NOT NULL
     AND upper(btrim(NEW.guia)) IS DISTINCT FROM upper(btrim(OLD.guia)) THEN
    INSERT INTO public.felynx_whatsapp_guias(pedido_id, guia) VALUES (NEW.id, btrim(NEW.guia))
    ON CONFLICT (pedido_id, guia_clave) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.felynx_encolar_guia() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER felynx_encolar_guia AFTER UPDATE OF guia ON public.felynx_pedidos
FOR EACH ROW EXECUTE FUNCTION public.felynx_encolar_guia();

CREATE FUNCTION public.felynx_guardar_guia(p_pedido uuid, p_guia text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.felynx_es_propietaria() THEN RAISE EXCEPTION 'Solo la propietaria de Felynx.'; END IF;
  IF length(btrim(coalesce(p_guia,''))) NOT BETWEEN 1 AND 100 OR p_guia ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Escribe un número de guía válido.';
  END IF;
  UPDATE public.felynx_pedidos SET guia = btrim(p_guia), actualizado_en = now()
  WHERE id = p_pedido AND estado <> 'Cancelado';
  IF NOT FOUND THEN RAISE EXCEPTION 'No se puede guardar la guía en ese pedido.'; END IF;
  RETURN true;
END $$;

CREATE FUNCTION public.felynx_estado_guias()
RETURNS TABLE (pedido_id uuid, whatsapp_consentido boolean, estado_whatsapp text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.felynx_es_propietaria() THEN RAISE EXCEPTION 'Solo la propietaria de Felynx.'; END IF;
  RETURN QUERY SELECT p.id, p.whatsapp_consentido, cola.estado
  FROM public.felynx_pedidos p
  LEFT JOIN public.felynx_whatsapp_guias cola
    ON cola.pedido_id = p.id AND cola.guia_clave = upper(btrim(p.guia));
END $$;
REVOKE ALL ON FUNCTION public.felynx_guardar_guia(uuid,text), public.felynx_estado_guias() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.felynx_guardar_guia(uuid,text), public.felynx_estado_guias() TO authenticated;

CREATE FUNCTION public.felynx_tomar_guia_whatsapp(p_destino_prueba text DEFAULT NULL)
RETURNS TABLE (id uuid, numero_pedido text, guia text, destinatario text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- Ante una caída tras contactar al proveedor, no se reenvía sin verificar el resultado.
  UPDATE public.felynx_whatsapp_guias SET estado = 'incierto', resultado = 'Proceso interrumpido'
  WHERE estado = 'procesando' AND tomado_en < now() - interval '10 minutes';
  UPDATE public.felynx_whatsapp_guias q
  SET estado = 'omitido', resultado = 'El pedido se canceló o cambió la guía'
  FROM public.felynx_pedidos p WHERE p.id = q.pedido_id AND q.estado = 'pendiente'
    AND (p.estado = 'Cancelado' OR NOT p.whatsapp_consentido
      OR upper(btrim(p.guia)) IS DISTINCT FROM q.guia_clave OR p.telefono !~ '^[0-9]{8}$');
  RETURN QUERY
    WITH siguiente AS (
      SELECT q.id, p.numero, '502' || p.telefono AS telefono
      FROM public.felynx_whatsapp_guias q JOIN public.felynx_pedidos p ON p.id = q.pedido_id
      WHERE q.estado = 'pendiente' AND p.estado <> 'Cancelado' AND p.whatsapp_consentido
        AND q.guia_clave = upper(btrim(p.guia)) AND p.telefono ~ '^[0-9]{8}$'
        AND (p_destino_prueba IS NULL OR '502' || p.telefono = p_destino_prueba)
      ORDER BY q.creado_en, q.id LIMIT 1 FOR UPDATE OF q SKIP LOCKED
    )
    UPDATE public.felynx_whatsapp_guias q SET estado = 'procesando', tomado_en = now()
    FROM siguiente s WHERE q.id = s.id RETURNING q.id, s.numero, q.guia, s.telefono;
END $$;

CREATE FUNCTION public.felynx_finalizar_guia_whatsapp(
  p_id uuid, p_estado text, p_proveedor_id text, p_resultado text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_estado NOT IN ('aceptado','rechazado','incierto') THEN RAISE EXCEPTION 'Estado inválido.'; END IF;
  UPDATE public.felynx_whatsapp_guias SET estado = p_estado,
    proveedor_id = left(p_proveedor_id, 250), resultado = left(p_resultado, 200)
  WHERE id = p_id AND estado = 'procesando';
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.felynx_tomar_guia_whatsapp(text),
  public.felynx_finalizar_guia_whatsapp(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.felynx_tomar_guia_whatsapp(text),
  public.felynx_finalizar_guia_whatsapp(uuid,text,text,text) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
